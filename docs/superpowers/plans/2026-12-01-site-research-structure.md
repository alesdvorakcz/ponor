# Site research data structure Implementation Plan (issue #91)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The shape researched site data lands in: four compact `dive_sites` columns and a synced
`dive_regions` list on every phone, a server-owned rich row per site served one site at a time and
cached on the phone, server-only provenance/facts/review tables, and a `push_changes` that changes a
column only when the pushed row carries its key.

**Architecture:**
- Server: files 2, 3, 4 and 8 edited in place, a new file 9 for the rich and server-only tables and the
  `site_details` RPC; an *Applying #91* block in `supabase/README.md` for the owner's project.
- Phone: Drizzle migration 0014; regions applied on pull like a catalogue table without a dirty flag;
  the rich row cached as one JSON document per site and parsed tolerantly when read.
- Every guarantee that cannot run here is pinned by the parity suites, and the SQL is proven on a
  throwaway PostGIS container.

**Tech Stack:** Expo + TypeScript, expo-sqlite + Drizzle (`npm run db:generate`), Supabase Postgres
(SQL pasted by the owner), Jest. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-01-site-research-structure-design.md`. Read it first.

## Global Constraints

- New server columns and tables use only the types schemaParity allows: `uuid`, `text`, `integer`,
  `double precision`, `jsonb`, `timestamptz`. No CHECK, no enum, no `boolean`.
- Every table has `created_at` and `updated_at` `timestamptz not null default now()`; synced tables
  (now including `dive_regions`) also `deleted_at timestamptz`; unsynced ones have none.
- No new trigger. The only triggers stay `dive_sites_text_caps` and `dive_centers_text_caps`.
- `region_id`, `research`, `notice` are never written by `push_changes`; `min_depth_m` is.
- Vocabularies, stored as words: research `verified` `unclear`; notice `sensitive` `prohibited`;
  current `none` `mild` `moderate` `strong` `variable`; source kind `wikipedia` `wikivoyage`
  `official` `article` `dive_center` `directory` `diver` `other`; evidence check `found` `not_found`
  `unchecked`.
- `research` and `notice` are capped at 40 (`VOCABULARY_CAP`) in file 8 and in `TEXT_CAPS`.
- `site_details` is the only new client-callable function; granted to `anon, authenticated` by name.
  Server-only tables get RLS on, `revoke all … from anon, authenticated`, no policy, no grant.
- Every file 2/3/4/8/9 statement stays safe to paste twice.
- Comments follow the files' house style: why, with the DESIGN.md section. No artifact links, keys,
  project URLs or real dive data anywhere (the repo is public).
- Before any push: `npm run typecheck && npm run lint && npm test -- --ci`, exactly what CI runs.
- Commit after each task with a message ending `(#91)`. Never push or open the PR without the owner's OK
  (given for this issue: one PR, `Closes #91`).

## Review Focus

1. **An old build pushes a row without a new key** (`min_depth_m`, `gear`, `features`). The held value
   survives. Pinned by Task 2's overlay assertions; executed in Task 6's throwaway run.
2. **A pushed explicit `null` still clears a column** — the key rule must not become "never clear".
   Executed in Task 6 (`min_depth_m` set, then pushed `null`).
3. **A rich document from a newer or broken server** — an extra key, a highlight that is a bare string,
   a `sources` entry that is not an integer, a `kind` this build does not know. The parser keeps every
   well-formed item and skips the rest. Task 5: "parses what it understands and skips the rest".
4. **`site_details` fails** (offline, refused). The cached document stays and is returned by
   `readSiteDetails`; nothing is deleted. Task 5: "keeps the cache when the call fails".
5. **A region arrives older than the copy here, or as a tombstone.** The older one is ignored; the
   tombstone is written, not deleted. Task 3: "applies regions by updated_at, tombstones included".

---

### Task 1: The compact columns and `dive_regions`, on both sides

**Files:**
- Modify: `supabase/migrations/20260902090100_schema.sql` (file 2): `create table if not exists public.dive_regions` **before** `dive_sites`, its `updated_at` index, and in `dive_sites` after `wreck_sunk_year`: `region_id uuid references public.dive_regions (id)`, `min_depth_m double precision`, `research text`, `notice text` (the order the owner's `alter table` appends them in).
- Modify: `supabase/migrations/20260902090200_rls.sql` (file 3): RLS, revoke, `grant select on table public.dive_regions to authenticated`, one SELECT policy `to authenticated using (true)`.
- Modify: `supabase/migrations/20260902090300_sync_rpcs.sql` (file 4): `min_depth_m` in the `dive_sites` insert and update lists; a `dive_regions` read in `pull_changes` (`sync_row`, by `updated_at > last_pulled_at`, no owner filter).
- Modify: `supabase/migrations/20260902090700_text_caps.sql` (file 8): `new.research := left(new.research, 40);` and `new.notice := left(new.notice, 40);` in `cap_site_text`, and the header table.
- Modify: `src/domain/catalogueCaps.ts` (`TEXT_CAPS.dive_sites.research`, `.notice` = `VOCABULARY_CAP`)
- Modify: `src/domain/types.ts`: `RESEARCH_VERDICT_VALUES = ['verified', 'unclear'] as const`, `ResearchVerdict`; `SITE_NOTICE_VALUES = ['sensitive', 'prohibited'] as const`, `SiteNotice`; `DiveSite` gains `regionId: string | null`, `minDepthM: number | null`, `research: ResearchVerdict | null`, `notice: SiteNotice | null`; new `interface DiveRegion { id; name: string | null; countries: string[]; createdAt; updatedAt; deletedAt: string | null }`.
- Modify: `src/db/schema.ts`: the four `diveSites` columns; `diveRegions` (`jsonArray<string>()` for `countries`, NOT NULL default `'[]'`, no dirty flag); `siteDetailsCache` (`site_id` text pk, `document` text not null, `fetched_at` text not null).
- Create: `src/db/migrations/0014_site_research.sql` (generated by `npm run db:generate`, then renamed with its journal tag, as 0006 and 0009 were) with a header comment like 0013's.
- Modify: `src/db/catalogue.ts` (`SERVER_AUTHORED` gains `regionId`, `research`, `notice`)
- Modify: `src/testing/migrationSql.ts`: new `PULL_ONLY_TABLES = { dive_regions: '<reason>' }`; `DEVICE_ONLY_TABLES.site_details_cache: '<reason>'`.
- Modify: `src/testing/fakeSyncServer.ts`: `ADMIN_COLUMNS` gains `region_id`, `research`, `notice` (rename it `SERVER_OWNED_COLUMNS`, refused on insert too, as the SQL does).
- Modify tests: `src/db/schemaParity.test.ts`, `src/db/syncRpcParity.test.ts`, `src/db/catalogue.test.ts`.

**Interfaces:**
- Produces: `diveRegions` and `siteDetailsCache` tables; `DiveRegion`, `ResearchVerdict`, `SiteNotice`;
  `PULL_ONLY_TABLES` (shared by both parity suites); the wire columns `region_id`, `min_depth_m`,
  `research`, `notice` on `dive_sites`.

- [ ] **Step 1: Write the failing tests**
  - `schemaParity`: add `dive_regions` to its synced list with empty `POSTGRES_ONLY_COLUMNS` /
    `LOCAL_ONLY_COLUMNS` entries; the dirty-flag test compares against synced minus `PULL_ONLY_TABLES`;
    add `'dive_regions.countries'` to `SETS`.
  - `syncRpcParity`: scope every push assertion (`push_changes carries/updates every column of %s`,
    the table allow-list) to tables not in `PULL_ONLY_TABLES`; add
    `it('pulls dive_regions whole and never takes it from a push')` asserting `pull_changes` reads
    `public.dive_regions` through `public.sync_row`, filters by `updated_at > last_pulled_at` and by no
    owner, and that `'dive_regions'` is absent from push's table allow-list;
    `PUSH_WRITES_NEITHER.dive_sites` gains `region_id`, `research`, `notice` with reasons (server-owned:
    a new build's dirty copy would overwrite what research set — spec, Approaches).
  - `catalogue.test.ts`: `it('cannot set the server-owned research fields on a create')` —
    `createDiveSite(db, { name: 'X', regionId: 'r', research: 'verified', notice: 'sensitive' } as never)`
    stores all three as `null`; `minDepthM: 4` is stored as `4`.
- [ ] **Step 2: Run them and see them fail**
  Run: `npx jest src/db/schemaParity src/db/syncRpcParity src/db/catalogue src/db/textCapsParity`
  Expected: FAIL (no `dive_regions`, columns missing, caps missing).
- [ ] **Step 3: Implement the SQL, the schema, the types and the migration** as listed under Files.
  `npm run db:generate`, rename the output to `0014_site_research`, add the header comment.
- [ ] **Step 4: Run the whole suite**
  Run: `npm run typecheck && npm test -- --ci`
  Expected: PASS, including `migrationUpgrade.test.ts` and `textCapsParity.test.ts` unchanged.
- [ ] **Step 5: Commit** — `Compact research columns and dive_regions, on the phone and the server (#91)`

### Task 2: `push_changes` changes a column only when the row carries its key

**Files:**
- Modify: `supabase/migrations/20260902090300_sync_rpcs.sql` (file 4): every upsert's `incoming` CTE, and the header comment's rule list (a fifth rule) and the `push_changes` comment.
- Modify: `src/db/syncRpcParity.test.ts`

**Interfaces:**
- Consumes: Task 1's file 4.
- Produces: nothing new for the client; the fake sync server already writes only the keys a row carries.

The two `incoming` forms (pin these exact texts in the test, whitespace-collapsed):

```sql
-- private tables: dives, certifications, gear_items, dive_samples (profiles joins on held.id = v_uid)
incoming as (
  select merged.*
    from jsonb_array_elements(coalesce(v_changes->'dives', '[]'::jsonb)) as pushed(value)
    left join public.dives as held on held.id = (pushed.value->>'id')::uuid
    cross join lateral jsonb_populate_record(null::public.dives, coalesce(to_jsonb(held), '{}'::jsonb) || pushed.value) as merged
)
-- community tables: dive_sites, dive_centers
incoming as (
  select coalesce(public.sync_site(to_jsonb(held), held.location), '{}'::jsonb) || pushed.value as payload
    from jsonb_array_elements(coalesce(v_changes->'dive_sites', '[]'::jsonb)) as pushed(value)
    left join public.dive_sites as held on held.id = (pushed.value->>'id')::uuid
)
```

- [ ] **Step 1: Write the failing test**
  `describe('a pushed row changes only the columns it carries (#91)')` with
  `it.each(PUSHED_TABLES)('%s reads its row as the server\'s copy with the pushed keys laid over it')`:
  the upsert's `with incoming as (…)` statement equals the form above for that table; and
  `it('leaves every do update set as excluded, so an absent key writes the held value back')`: every
  `updated` expression of every upsert is `excluded.<column>` or `v_now`. Keep every existing assertion.
- [ ] **Step 2: Run it and see it fail**
  Run: `npx jest src/db/syncRpcParity`
  Expected: FAIL on all seven tables.
- [ ] **Step 3: Rewrite the seven `incoming` CTEs**; leave every insert list, value list and update list as they are.
- [ ] **Step 4: Run it and see it pass**
  Run: `npx jest src/db/syncRpcParity src/cloud`
  Expected: PASS.
- [ ] **Step 5: Commit** — `push_changes keeps a column the pushed row does not carry (#91)`

### Task 3: Regions reach the phone

**Files:**
- Create: `src/db/regions.ts`, `src/db/regions.test.ts`
- Modify: `src/cloud/sync.ts` (a `PULLED_ONLY_TABLES` list beside `SYNCED_TABLES`, read by `readChangeSet` and `applyChanges`, never by the push)
- Modify: `src/cloud/localLogbook.ts` (sign-out wipe calls `wipeDiveRegions`)
- Modify: `src/testing/fakeSyncServer.ts` (pull returns `dive_regions`; push refuses it as an unknown table; `putRegion(row)` helper)
- Modify tests: `src/cloud/sync.test.ts`, `src/cloud/localLogbook.test.ts`, `src/db/wipe.test.ts` if it lists wipes

**Interfaces:**
- Consumes: `diveRegions`, `DiveRegion` (Task 1).
- Produces: `applyPulledRegions(db: Db, rows: readonly DiveRegion[]): Promise<string[]>`,
  `wipeDiveRegions(db: Db): Promise<void>` (through the shared visiting wipe, as `wipeDiveSites`).

- [ ] **Step 1: Write the failing tests**
  - `regions.test.ts`: `it('applies regions by updated_at, tombstones included')` — a newer row replaces,
    an older one is ignored, a row with `deletedAt` is stored with it; `it('wipes every region')`.
  - `sync.test.ts`: `it('stores the regions a pull delivers, and never pushes one')`.
  - `localLogbook.test.ts`: sign-out leaves `dive_regions` empty.
- [ ] **Step 2: Run them and see them fail**
  Run: `npx jest src/db/regions src/cloud/sync src/cloud/localLogbook`
- [ ] **Step 3: Implement.** `applyPulledRegions` is `insert … on conflict(id) do update set <every column from excluded> where excluded.updated_at > dive_regions.updated_at`, the update set derived from the table's columns as `applyPulledRows` does.
- [ ] **Step 4: Run them and see them pass**, then `npm test -- --ci`.
- [ ] **Step 5: Commit** — `Regions come down with every pull and go at sign-out (#91)`

### Task 4: File 9 — the rich row, the server-only tables and `site_details`

**Files:**
- Create: `supabase/migrations/20260902090800_site_research.sql` (file 9): `dive_site_details`, `catalogue_provenance`, `dive_site_facts`, `dive_site_review_notes` (spec, *The structure*), their indexes, `create index if not exists dive_sites_region_id_idx on public.dive_sites (region_id)`, RLS + revoke for all four, and `site_details(p_site_id uuid)`.
- Create: `src/db/siteResearchParity.test.ts`
- Modify: `src/testing/migrationSql.ts` (`UNSYNCED_TABLES` gains the four, with reasons)
- Modify: `src/db/schemaParity.test.ts` (`POSTGRES_ONLY_TABLES` gains the four; the table-grant count excludes a new `CLOSED_TABLES` record — the four, each "reached only through `site_details` or by the owner's role" — and asserts those have no grant and no policy)

**Interfaces:**
- Produces: the RPC `site_details(p_site_id uuid) returns jsonb` with the document in the spec.

- [ ] **Step 1: Write the failing tests** (`siteResearchParity.test.ts`, reading file 9 with `parseFunctionSql`):
  - `it('serves every column of dive_site_details by name, and nothing else')`: the document's keys
    are `site_id` and every other column of `dive_site_details` but `created_at`, with the six
    condition columns nested under `'conditions'`; no `to_jsonb(` in the body.
  - `it('reads one site of one table, by its argument')`: the body references `public.dive_site_details`
    only, and its `where` is `d.site_id = p_site_id`.
  - `it('runs as its owner with an empty search_path, and says why')`: attributes contain
    `security definer`, `set search_path = ''`, `volatile`.
  - `it('grants site_details to anon and authenticated by name, and nothing else in file 9 to anyone')`.
  - `it('closes the four tables: RLS on, everything revoked, no policy')`.
  - `it('spells timestamps through iso_z')`: `researched_at` and `updated_at` go through `public.iso_z(`.
- [ ] **Step 2: Run them and see them fail**
  Run: `npx jest src/db/siteResearchParity src/db/schemaParity src/db/syncRpcParity`
- [ ] **Step 3: Write file 9**, with a header like file 7's: what it holds, why a definer function (the
  spec's Approaches), what `anon` gets and why, and that its tables can change after release.
- [ ] **Step 4: Run the whole suite** — `npm test -- --ci`, PASS.
- [ ] **Step 5: Commit** — `File 9: researched site detail, served one site at a time (#91)`

### Task 5: The rich document on the phone

**Files:**
- Create: `src/domain/siteDetails.ts`, `src/domain/siteDetails.test.ts`
- Create: `src/db/siteDetailsCache.ts`, `src/db/siteDetailsCache.test.ts`
- Create: `src/cloud/siteDetails.ts`, `src/cloud/siteDetails.test.ts`
- Modify: `src/testing/fakeSyncServer.ts` (`site_details` answers from `putSiteDetails(siteId, document)`; callable without a session)

**Interfaces:**
- Consumes: `siteDetailsCache` (Task 1); the RPC document (Task 4).
- Produces:
  - `domain/siteDetails.ts`: `SourcedText { text: string; sources: number[] }`,
    `SiteSource { n: number; kind: string | null; url: string | null; title: string | null; publisher: string | null; readAt: string | null }`,
    `SiteConditions { visibilityMinM, visibilityMaxM, waterTempMinC, waterTempMaxC: number | null; current: string | null; bestMonths: number[] }`,
    `FieldVariants { field: string; values: { value: number | string; sources: number[] }[] }`,
    `SiteDetails { siteId: string; history: SourcedText | null; highlights: SourcedText[]; hazards: SourcedText[]; conditions: SiteConditions; variants: FieldVariants[]; sourceLevel: SourcedText | null; noticeText: SourcedText | null; sources: SiteSource[]; researchedAt: string | null; researchVersion: number | null; updatedAt: string | null }`,
    `parseSiteDetails(value: unknown): SiteDetails | null`.
  - `db/siteDetailsCache.ts`: `readSiteDetails(db: Db, siteId: string): Promise<SiteDetails | null>`,
    `storeSiteDetails(db: Db, siteId: string, document: unknown, fetchedAt: string): Promise<void>`
    (a `null` document deletes the site's row).
  - `cloud/siteDetails.ts`: `fetchSiteDetails(client: SupabaseClient, db: Db, siteId: string): Promise<SiteDetails | null>`
    — throws on a refused call without touching the cache.

- [ ] **Step 1: Write the failing tests**
  - `siteDetails.test.ts`: `it('parses the document site_details returns')` (the spec's example);
    `it('parses what it understands and skips the rest')` — an extra top-level key, a highlight `"x"`,
    `sources: [1, '2', 2.5]` → `[1]`, a source `kind: 'podcast'` kept as `'podcast'`, `best_months`
    `[0, 3, 13]` → `[3]`; `it('answers null for anything but an object with a site_id')`.
  - `siteDetailsCache.test.ts`: `it('stores the document and reads it back parsed')`;
    `it('forgets a site the server has no detail for')`.
  - `siteDetails.test.ts` (cloud): `it('fetches as a guest and caches the answer')` (session `null`);
    `it('keeps the cache when the call fails')` (`server.refusal` set → throws, `readSiteDetails` still
    returns the earlier document); `it('calls site_details with p_site_id')`.
- [ ] **Step 2: Run them and see them fail**
  Run: `npx jest src/domain/siteDetails src/db/siteDetailsCache src/cloud/siteDetails`
- [ ] **Step 3: Implement.** The parser is hand-written guards like `src/domain/words.ts`, no new
  dependency; the cache writes the document with `JSON.stringify` and `fetchedAt` from the caller.
- [ ] **Step 4: Run them and see them pass**, then `npm run typecheck && npm test -- --ci`.
- [ ] **Step 5: Commit** — `The phone caches a site's researched detail, one document per site (#91)`

### Task 6: Prove it on a throwaway Postgres, and the server README

**Files:**
- Modify: `supabase/README.md`: header paragraph (nine files), the file table (file 9), the order notes
  (file 9 needs files 2 and 4), *Applying #91* (spec, *Applying #91*, in SQL, with what each step needs
  and that an old build keeps syncing), *Re-running*, *The parity checks* (siteResearchParity), and the
  proof under *Applying #91* (never "not applied yet" — Applied is a log of runs only).
- Harness (outside the repo): `.superpowers/issue-91/pgcheck/`, from the main checkout's
  `.superpowers/kept/issue-31/pgcheck/shim.sql`.

- [ ] **Step 1: Fresh project.** `postgis/postgis:16-3.4` container; shim; files 1–9 in order; all succeed; then all nine again: no error, no change.
- [ ] **Step 2: Upgrade.** A second container with `origin/main`'s files 1–8, seeded with a site, a centre, a dive (with `gear` and `features`), then the *Applying #91* block exactly as written in the README; then the block again.
- [ ] **Step 3: Behaviour, as an `authenticated` diver through the shim:**
  push a site with `min_depth_m: 5` → 5; push it without the key → 5; push `min_depth_m: null` → null;
  push `region_id`/`research`/`notice` → ignored; push a dive without `gear` and `features` → both kept;
  a 60-character `notice` written as the owner → cut to 40; `pull_changes` returns `dive_regions`.
- [ ] **Step 4: Access:** as `anon`, `site_details(<id>)` returns the document and `select … from dive_site_details` is refused; as `authenticated`, the same; unknown id → `null`; the three server-only tables refuse both roles.
- [ ] **Step 5: Write the README sections** with what the runs showed, and commit — `Applying #91, proven on a throwaway Postgres (#91)`

### Task 7: DESIGN.md

**Files:**
- Modify: `DESIGN.md`: §5 (RPC list gains `site_details`; the anon note: one definer door, granted to
  `anon` on purpose); §6 (`dive_sites` gains the four columns; new entries for `dive_regions`,
  `dive_site_details`, the three server-only tables and `site_details_cache`); §7 (the push changes the
  columns a row carries, not the whole row; pull carries `dive_regions`; "Five tables" sentence → seven
  pushed, eight pulled); §10 (one entry: why three layers, why the three columns are server-owned, why
  the overlay, why a JSON cache, why a definer function — short, as #58's).

- [ ] **Step 1: Write the sections.**
- [ ] **Step 2: Run `npm test -- --ci`** (some suites read DESIGN.md); PASS.
- [ ] **Step 3: Commit** — `DESIGN.md: the research data structure (#91)`

### Task 8: Ship

- [ ] **Step 1:** `git fetch origin main` and rebase if main moved; resolve DESIGN.md §10 and README by keeping both sides.
- [ ] **Step 2:** `npm run typecheck && npm run lint && npm test -- --ci` — all PASS; paste the counts into the PR.
- [ ] **Step 3:** Push `issue-91-site-research-structure`, open the PR `Site research: the data structure (#91)` with `Closes #91`, a summary, the proof, and **Needs your call**: paste *Applying #91* before the build; nothing else.

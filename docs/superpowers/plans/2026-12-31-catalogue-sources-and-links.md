# Catalogue Sources and Centre Links Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The catalogue can hold everything the finished research found: places from other sources, confirmed pins, centres' facts, and the sites a centre goes to.

**Architecture:** One change to stored data, a set of site ids on `dive_centers` rendered from a server-only table of links. Everything else is the import: its per-field rule gets a source beneath OpenStreetMap (the list of other sources) and one above all (the owner's answers), both kept as rows of `catalogue_provenance`.

**Tech Stack:** Postgres on Supabase (plain SQL files the owner pastes), Expo + expo-sqlite + Drizzle, Node `.mjs` scripts with `node:test`, Jest.

**Spec:** `docs/superpowers/specs/2026-12-31-catalogue-sources-and-links-design.md`

**Four pull requests**, each on its own branch from `main`, each with its part of DESIGN.md:

| PR | Branch | Tasks | Migrations |
|---|---|---|---|
| 1 · the link (#196) | `issue-196-centre-sites` | 1–2 | server: **file 17 `20260902091600_center_sites.sql`**, in-place additions to files 2, 8 and 10; phone: **Drizzle `0023`** |
| 2 · other sources (#236) | `issue-236-other-sources` | 3–7 | none |
| 3 · positions (#236) | `issue-236-positions` | 8–9 | none |
| 4 · centres (#236) | `issue-236-centres` | 10–12 | none |

1 and 2 can run side by side; 3 needs 2; 4 needs 1, 2 and 3. PR 1's branch starts from the branch that holds the spec and this plan, so both arrive with it. PR 1's body says *Part of #196*, 2 and 3 *Part of #236*. PR 4's too: #236 closes when the owner has run the import.

## Global Constraints

- **Never run `import.mjs` or `reset.mjs` against the project, with or without `--write`.** Every run goes to a local throwaway Postgres.
- The owner pastes SQL himself. Ask him before starting PR 1's `supabase/` work. *Applying #196* is pasted **before PR 1 is merged**.
- `~/Sources/ponor-research` is private. No quote, result, contact or centre's name from it enters this repository, tests included. A script may write there only with `--write`, and a session runs it only on the owner's word.
- No column of a type that can refuse a value, but uuid, timestamps and `jsonb`: words are `text`, no CHECK, no enum (DESIGN.md §10).
- Every function in `public` is revoked `from public, anon, authenticated` by name in the file that creates it.
- Every pulled row that changes gets a new `updated_at` in the same statement.
- Source words: `osm`, `submersion`, `wikidata`, `fknms`, `page`; provenance-only words: `research`, `centre_research`, `owner`.
- Same name within **200 m** joins; within **5 km** asks. A centre's list holds at most **200** ids.
- A second run over the same input writes nothing. Every import test that writes runs it twice.
- Commits, PRs and docs in English, no attribution lines, no artifact links, no Supabase address.
- Before each PR: `npm run typecheck && npm run lint && npm test -- --ci && node --test 'scripts/osm/*.test.mjs' 'scripts/research/*.test.mjs' 'scripts/catalogue/*.test.mjs' 'scripts/web/*.test.mjs'`, and the database tests against the throwaway Postgres (`scripts/catalogue/README.md`, *Tests*; `supabase/tests/README.md`).

## Review Focus

- A centre with more than 200 links: the list is cut, and the next run does not stamp the centre again. (Task 1)
- Two OpenStreetMap places within 200 m of one listed place, both with its name: neither is joined, the owner is asked. (Task 4)
- An answer that names an element OpenStreetMap no longer has: it is listed, and the rest of the run goes on. (Task 5)
- A person emptied a centre's phone that the website would fill: it stays empty, on this run and the next. (Task 10)
- Two centres were merged, and both have a result with the same site: the survivor has it once, and a second run changes nothing. (Task 11)

---

# PR 1 · The link between a centre and a site

### Task 1: The server's table, the column and its one writer

**Files:**
- Create: `supabase/migrations/20260902091600_center_sites.sql`, `supabase/tests/center_sites.sql`
- Modify: `supabase/migrations/20260902090100_schema.sql` (`dive_centers`), `…090700_text_caps.sql` (`cap_center_text`), `…090900_review.sql` (`merge_place`), `supabase/README.md`, `supabase/tests/README.md` and `run.sh` (default `SECTION` 196)
- Test: `src/db/schemaParity.test.ts`, `src/db/syncRpcParity.test.ts`, `src/db/textCapsParity.test.ts`, `src/db/reviewParity.test.ts`, `src/db/catalogueRpcParity.test.ts`, `scripts/catalogue/caps.mjs` + `caps.test.mjs`

**Interfaces — produces:**

```sql
-- file 2, after dive_centers.agencies
site_ids jsonb not null default '[]'::jsonb,
-- file 8, in cap_center_text
new.site_ids := public.cap_text_set(new.site_ids, 200, 36);

-- file 17
create table if not exists public.center_site_links (
  center_id uuid not null references public.dive_centers (id),
  site_id uuid not null references public.dive_sites (id),
  origin text not null,                          -- research · person
  removed_at timestamptz,                        -- a person's "it does not go there"
  evidence jsonb not null default '{}'::jsonb,   -- { name, quote, url, read_at, place }
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (center_id, site_id)
);                                               -- and an index on (site_id)
public.refresh_center_sites(p_centers uuid[]) returns setof uuid
public.set_center_site(p_center uuid, p_site uuid, p_on boolean) returns void
public.move_center_site_links(p_kind text, p_id uuid, p_into uuid) returns void
```

- [ ] **Step 1: Write `supabase/tests/center_sites.sql`** in the form of `website.sql` (`\echo case:` before each block, `assert` in `do` blocks), with these cases:
  - *the list is the ids of the live links in id order*: three links, one with `removed_at` → `site_ids = [a, b]`.
  - *a refresh that changes nothing stamps nothing*: second `refresh_center_sites` returns no row and `updated_at` is unchanged.
  - *201 links give 200 ids, and a second refresh returns no row.*
  - *set_center_site on, off, on again*: `origin = 'person'`, `removed_at` set and cleared, the list follows, also over a row of `research`.
  - *set_center_site refuses*: unknown centre or site → `P0002`; a pending, hidden, merged or deleted one → `55000`.
  - *merge of two sites*: a centre linked to both keeps one; a centre linked to the merged one has the survivor; a person's `removed_at` on the merged one beats research's link to the survivor; both a person's → the survivor's row stays.
  - *merge of two centres*: the survivor has the union, the merged centre `[]`, both stamped.
  - *nobody else*: as guest and as a diver, `select` on the table and each of the three functions → `42501`.
  - *the pull carries it*: `pull_changes` and `pull_catalogue` return `site_ids` on a centre; a `push_changes` that sends `site_ids` changes nothing.
- [ ] **Step 2: Run it** — `supabase/tests/run.sh fresh supabase/tests/center_sites.sql`. Expected: FAILED, `relation "public.center_site_links" does not exist`.
- [ ] **Step 3: Write file 17 and the three additions.** All three functions `security definer`, `set search_path = ''`, revoked by name; RLS on the table, no policy, `revoke all … from anon, authenticated`. `refresh_center_sites` limits the rendered list to 200 before it compares with the held one, so the cap never makes a difference by itself. `merge_place` calls `move_center_site_links(p_kind, p_id, p_into)` beside `move_place_versions`; that function ends with `refresh_center_sites` of every centre it touched. File 3's column grants do not change: a phone may not write the column.
- [ ] **Step 4: Run it again.** Expected: every case, exit 0. Then `fresh` with `review.sql`, `admin.sql`, `own_versions.sql` and `function_grants.sql`: exit 0.
- [ ] **Step 5: Bring the parity tests to it**: `site_ids` in `schemaParity`'s `SETS` and `COLUMN_GRANT_TABLES`' reason for `dive_centers`; in `syncRpcParity`'s refused columns with the reason *"#196: rendered from `center_site_links`; a phone never authors it, and its unsent edit would overwrite the list"*; in `catalogueRpcParity`'s list of what a centre's suggestion may not propose; `site_ids: set(200, 36)` in `caps.mjs`. `site_ids` does **not** go into `CENTRE_FIELDS`: the per-field rule never writes it.
- [ ] **Step 6: Write *Applying #196*** in `supabase/README.md`: one `begin … commit` with `alter table public.dive_centers add column if not exists site_ids jsonb not null default '[]'::jsonb;`, then the whole of files 8, 10 and 17. Say *paste it before the merge* and why (`fromWireRow` refuses a row without a column the build knows; an older build drops it). One check, on its own:

```sql
select (select column_default from information_schema.columns
         where table_schema = 'public' and table_name = 'dive_centers' and column_name = 'site_ids') as list,
       to_regclass('public.center_site_links') is not null as links,
       position('move_center_site_links' in pg_get_functiondef('public.merge_place(text, uuid, uuid)'::regprocedure)) > 0 as merge_moves,
       position('site_ids' in pg_get_functiondef('public.cap_center_text()'::regprocedure)) > 0 as capped;
-- expected: '[]'::jsonb, true, true, true
```

- [ ] **Step 7: Run the upgrade** — `supabase/tests/run.sh fresh supabase/tests/center_sites.sql && supabase/tests/run.sh upgrade supabase/tests/center_sites.sql`, and `npm test -- src/db`. Expected: both exit 0, the partial paste answers the check otherwise, Jest green.
- [ ] **Step 8: Commit** — `A centre's sites on the server (#196)`.

### Task 2: The phone's column

**Files:**
- Create: `src/db/migrations/0023_center_sites.sql` (with `npm run db:generate`, then the header and the data statements by hand)
- Modify: `src/db/schema.ts` (`diveCenters`), `src/domain/types.ts` (`DiveCenter`), `src/db/catalogue.ts` (`SERVER_AUTHORED`), `src/domain/dataExport.ts`, `DESIGN.md` §6, §7, §10
- Test: `src/db/migrationUpgrade.test.ts`, `src/cloud/sync.test.ts`, `src/db/catalogue.test.ts`, `src/domain/dataExport.test.ts`

**Interfaces — produces:** `DiveCenter.siteIds: string[]` (never null; column `site_ids`, `jsonArray<string>()`, NOT NULL, `'[]'`). Its doc comment holds the reader's rule: *a reader skips an id it does not hold and a site that is hidden, merged or deleted*.

- [ ] **Step 1: Write the failing tests.**

```ts
// migrationUpgrade.test.ts — describe('0023: a centre lists its sites (#196)')
it('adds site_ids, [] on every centre already kept, and keeps every row')
it('moves both watermarks back to the paste and re-stamps the clean centres since, so one pull brings the list')
// as 0022's test: sync_state and guest_catalogue at a later stamp both go to PASTE with position null; one at an
// earlier stamp stays; user_id and email are kept; a clean centre stamped since is '1970-01-01T00:00:00.000Z', a dirty
// one and an older one keep theirs; after pullChanges the centre holds ["s1","s2"]; no dive_sites row is touched.

// sync.test.ts — NOT_NULL_DEFAULTS gains dive_centers: { site_ids: [] }
it('lands a pulled site_ids in siteIds')
// A push sends the whole row, `site_ids` too, as it sends `source`; that the server ignores it is Task 1's case.

// catalogue.test.ts: createDiveCenter and updateDiveCenter given siteIds: ['x'] store [], beside the test for `source`
// dataExport.test.ts: version 8, and diveCenters[0].siteIds equals the stored array
```

- [ ] **Step 2: Run** `npm test -- src/db src/cloud src/domain/dataExport.test.ts`. Expected: FAIL, no such column.
- [ ] **Step 3: Implement.** The migration after its `ALTER TABLE`:

```sql
UPDATE `sync_state` SET `last_pulled_at` = '<PASTE>', `position` = NULL WHERE `id` IN ('sync_state', 'guest_catalogue') AND `last_pulled_at` > '<PASTE>';--> statement-breakpoint
UPDATE `dive_centers` SET `updated_at` = '1970-01-01T00:00:00.000Z' WHERE `dirty` = 0 AND `updated_at` >= '<PASTE>';
```

  `<PASTE>` is midnight UTC of the day the branch starts, so never later than the owner's paste; the column can be filled only after it. `siteIds` joins `source` in `SERVER_AUTHORED`; `sync.ts` needs no change. `EXPORT_VERSION` 8 with the line *8: a centre's `siteIds` arrives (#196)*.
- [ ] **Step 4: Run** the same tests, then `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: DESIGN.md**: §6 the column and the table, §7 that it is pulled, and ignored in a push, §10 one entry dated 2026-12-31 with why a list and not a table (spec, *Approaches*). Commit — `A centre's sites on the phone (#196)`.
- [ ] **Step 6: Open PR 1.** Its body gives the owner the paste to do before he merges, and the two harness runs.

---

# PR 2 · Places from other sources

### Task 3: The list, and the owner's answers

**Files:**
- Create: `scripts/catalogue/others.mjs`, `scripts/catalogue/build-others.mjs`, `scripts/catalogue/answers.mjs`, `scripts/catalogue/answer.mjs`, and a `.test.mjs` for the first and third
- Modify: `scripts/research/paths.mjs` (`others: 'other-places.jsonl'`, `answers: 'answers.jsonl'` in `repoPaths`)

**Interfaces — produces:**

```js
readOthers(file) // → [{ id, source, source_id, name, lat, lon, page, read_at }], [] when the file is missing
buildOthers({ submersion, positions }) // the two pilot files' content → the same rows
readAnswers(file) // → { samePlace: Map<`${id} ${key}`, row>, position: Map<key, row>, leaveOut: Map<key, row>, website: Map<key, row> }
appendAnswer(file, row, now) // validates, adds `at`, appends one line
```

One line of `answers.jsonl`, by `question`:

| `question` | Other keys | `answer` |
|---|---|---|
| `same_place` | `id` (ours), `key` (`osm:node/1`); with *yes* `pin`: `ours` or `osm` | `yes` · `no` |
| `position` | `key` (`osm:…` or `site:…`); with *here* `lat`, `lon`, `url` | `here` · `keep` · `unknown` |
| `leave_out` | `key` | `yes` · `no` |
| `website` | `key`, `url` | `yes` · `no` |

- [ ] **Step 1: Failing tests**: a list row with an unknown source, a bad uuid, a position outside the world, or an id or a `(source, source_id)` that is there twice stops with the line's number; `buildOthers` gives `source_id` = the catalogue's own id for `submersion`, `wikidata` and `fknms`, and our id for `page`, whose `page` is the url of the position research used (`positions[]` with `ok`, nearest to the pin of the result); `readAnswers` keeps the last line for a question, and stops on an unknown question, a missing key or `here` without a position; a missing file is no answers.
- [ ] **Step 2: Run** `node --test 'scripts/catalogue/others.test.mjs' 'scripts/catalogue/answers.test.mjs'`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** `build-others.mjs` and `answer.mjs` print what they would write and write only with `--write`. `answer.mjs <question> <key…> <answer> [--lat --lon --url --pin]`.
- [ ] **Step 4: Run again.** Expected: PASS. Commit — `The list of other sources and the owner's answers (#236)`.

### Task 4: One place from two sources

**Files:** Create `scripts/catalogue/same-place.mjs`, `same-place.test.mjs`. Move `metres` from `plan.mjs` here and import it back.

**Interfaces:**
- Consumes: `folded`, `oneName`, `isSharedName` (`scripts/research/names.mjs`); `answers.samePlace`.
- Produces:

```js
JOIN_METRES = 200; ASK_METRES = 5000;
matchPlaces(others, osmPlaces, answers)
// others, osmPlaces: [{ key, names: string[], location: { latitude, longitude } }]  key `site:<id>` · `osm:<id>`
// → { joined: Map<otherKey, { key: osmKey, pin: 'ours' | 'osm' | null }>,
//     asks: [{ id, key, metres, because: 'near' | 'alike' | 'shared' | 'several' }] }
```

- [ ] **Step 1: Failing tests**, all with invented names:

| Case | Expected |
|---|---|
| same name (case and accents aside), 150 m | joined, `pin: null` |
| same name, 1,100 m | asks `near` |
| same name, 5,100 m | neither |
| *Hermes* and *Hermes Wreck Tail*-like near names (`oneName` true, `folded().plain` differs), 100 m | asks `alike` |
| *Lighthouse* twice, 50 m | asks `shared` |
| two OSM places of that name within 200 m | asks `several`, twice, none joined |
| the match is only by an other name or a corrected name | as by the name |
| answer *yes*, `pin: 'ours'`, 1,100 m | joined, `pin: 'ours'` |
| answer *no*, 150 m | neither, and no question |
| one of two asks answered *yes* | that one joined, the other no longer asked |

- [ ] **Step 2: Run, see it fail. Step 3: Implement. Step 4: Run, see it pass.** `node --test scripts/catalogue/same-place.test.mjs`
- [ ] **Step 5: Commit** — `When two sources mean one place (#236)`.

### Task 5: The import plans places of any source

**Files:**
- Modify: `scripts/catalogue/import.mjs` (`buildDesired`, `withState`, `main`), `plan.mjs`, `values.mjs`, `research.mjs`, `summary.mjs`, `testing.mjs`, `scripts/osm/classify.mjs`
- Test: `import.test.mjs`, `plan.test.mjs`, `values.test.mjs`, `scripts/osm/classify.test.mjs`

**Interfaces:**
- Consumes: Task 3's rows and answers, Task 4's `matchPlaces`.
- Produces: a desired item keeps `{ table, sourceId, kind, osm, research, result, ownName, gone? }` and gains optional parts, so today's tests stay as they are:

```js
source: 'osm'            // default; else the list's word, and `osm` holds that source's values
id: null                 // the id to insert under
beneath: null            // { source, sourceId, values }: the list's layer under OSM's, for a joined place
otherValues(row, regions) // values.mjs: name, location, country, region_id, source, status 'active'; every other site field null or []
isNamedWreck(tags)       // classify.mjs
stackValues(...layers)   // values.mjs: a later layer's value wins where it is not empty
```

  New lists in `plan.listed`: `waitingUnclear`, `waitingSamePlace`, `joined`, `samePlaceTwice`, `leftTheList`, `answersUnused`; each with a title in `summary.mjs`.

- [ ] **Step 1: Failing tests in `plan.test.mjs` and `import.test.mjs`**, each followed by a second run over `stateAfter` that plans nothing:
  - A verified listed place with no OSM match: one insert under **its own id**, `source` the list's word, provenance `<word>:<source_id>` and `research:<id>`, its layers loaded.
  - Unclear → `waitingUnclear`, nothing written. No result → the same. `no` → `skippedNo`. Unclear or `no` with `notice: 'prohibited'` → inserted, `status: 'active'`, the notice set.
  - Loaded before, now `no` without a ban → `status: 'hidden'`.
  - `restated` leaves its result alone: a corrected name in it is still a correction.
  - Joined, neither in the catalogue: one insert under the list's id, OSM's name, pin and `source: 'osm'`, three provenance rows; with `pin: 'ours'` the list's pin, and its country and region.
  - Joined, OSM's already in the catalogue: no insert; the list's provenance row points at that place; the place's id is unchanged.
  - Joined, the list's already in the catalogue: `osm:` provenance on that id, values become OSM's where nobody touched them, and a name an admin corrected stays and is `bothChanged`.
  - Both already in the catalogue under two ids → `samePlaceTwice`, nothing else.
  - Two results for a joined place: verified beats unclear though older; both verified → newer; one found a ban the other did not → listed under `joined`; research's last values are found by place, so the second run writes nothing.
  - The list changes its pin: applied where nobody touched it; where an admin did, `keptCorrections`, and **no suggestion**.
  - A row gone from the list → `leftTheList`, place untouched, not `vanished`.
  - An answer whose `key` OSM no longer has → `answersUnused`, the other places planned as before.
  - A named wreck with no depth, or 60 m: verified → inserted; `no` with a ban → inserted; no result → not listed. `classifyOsmTags` still says `skip`, and the research queue (`queue.test.mjs`) is unchanged.
  - A wreck candidate, unclear, banned → inserted.
  - A result `site:<id>` whose id is not in the list goes the way of a diver's place, as today.
  - `page`: the result's `details.sources` gains `{ n: max + 1, kind: 'other', url, title: <host>, publisher: <host>, read_at }` unless it has that url; numbers already given do not move.
- [ ] **Step 2: Run** `node --test 'scripts/catalogue/*.test.mjs' 'scripts/osm/*.test.mjs'`. Expected: the new ones FAIL, the old ones pass.
- [ ] **Step 3: Implement.** The rule itself does not change: `E` becomes `overlay(stackValues(beneathLast, osmLast), resLast)` and `T` the same of today's values. A confirmed pin of a join is planned in Task 8's layer; until then `pin: 'ours'` keeps the list's `location` in the target.
- [ ] **Step 4: Run again.** Expected: all PASS. Commit — `The import creates places of other sources (#236)`.

### Task 6: The database, the reset, and a whole run

**Files:** Modify `scripts/catalogue/db.mjs`, `reset.mjs`, `scripts/catalogue/README.md`; test `db.test.mjs`, `reset.test.mjs`, `import.test.mjs`.

**Interfaces — produces:** `NOT_A_SOURCE = ['research', 'centre_research', 'owner']` in `db.mjs`; a place is imported when a provenance row with any other source names it.

- [ ] **Step 1: Failing tests** (integration): the reset restores a place whose only source is `wikidata`; a joined place is restored once, to the stacked values; a diver's researched place is still left alone; import → import writes nothing; import → reset → import gives the same rows and ids.
- [ ] **Step 2: Run** with `PONOR_TEST_DATABASE_URL`, `--test-concurrency=1`. Expected: FAIL.
- [ ] **Step 3: Implement**: `IMPORTED_SITES`, `IMPORTED_CENTERS` by `source <> all(NOT_A_SOURCE)`; `planReset` by place, not by row.
- [ ] **Step 4: Run again**, PASS. Then one run of `import.mjs --write` on the throwaway database with the real research folder (read only) and a fresh Overpass answer, and a second: the second prints *Nothing to write*. Put the counts, no names, into the PR.
- [ ] **Step 5: README and DESIGN.md** §5, §8 (the licences), §10. Commit — `The reset knows every source (#236)`.

### Task 7: The credits

**Files:** Modify `src/domain/sitePage.ts`, `src/format/display.ts` (`formatCreditLine`), `src/i18n/en.ts`, `src/i18n/cs.ts`, `website/app/text.ts`, `website/app/routes/about.tsx`; test `sitePage.test.ts`, `display.test.ts`, `website/test/page.test.ts`.

**Interfaces — produces:** `CreditLine` gains `{ kind: 'submersion' } | { kind: 'wikidata' } | { kind: 'fknms' }`; `creditLines` gives one for that `source`, for a site and a centre; `page` and an unknown word give none.

| | English | Czech |
|---|---|---|
| `submersion` | Place data © Submersion contributors, ODbL. | Data o místě © přispěvatelé Submersion, ODbL. |
| `wikidata` | Place data from Wikidata, through the Submersion catalogue, ODbL. | Data o místě z Wikidat, přes katalog Submersion, ODbL. |
| `fknms` | Place data from NOAA's Florida Keys buoys, through the Submersion catalogue, ODbL. | Data o místě z bójí NOAA na Florida Keys, přes katalog Submersion, ODbL. |

Website foot: *Place data © OpenStreetMap contributors and Submersion contributors, under the ODbL. The texts are Ponor's own words.* On *What is Ponor*: *They come from OpenStreetMap, from Submersion's open catalogue, which also holds places from Wikidata and from the buoys of the Florida Keys National Marine Sanctuary, and from divers who added them.*

- [ ] **Step 1: Failing tests** for each word, for `page`, for `null` and for `'something_new'`. **Step 2:** run, FAIL. **Step 3:** implement. **Step 4:** run, PASS; `npm test` in `website/` too.
- [ ] **Step 5: Commit** — `Credit every source of a place (#236)`. Open PR 2; show the owner the six lines.

---

# PR 3 · Positions

### Task 8: A pin the owner confirmed

**Files:** Modify `scripts/catalogue/values.mjs`, `plan.mjs`, `import.mjs`, `reset.mjs`, `summary.mjs`; tests beside them.

**Interfaces:**
- Consumes: `answers.position`, `answers.samePlace[…].pin`.
- Produces: `ownerValues(answers, keys)` → `{ location?, research? } | null`, `keys` being every key of the place; a desired item's `owner` (default `null`); a provenance row `owner:<key>` whose `last_values` hold only what the owner decided; it is the top layer of `E`, `T` and the reset.

| Answer | `ownerValues` |
|---|---|
| `here` | `{ location, research: 'verified' }` |
| `keep` | `{ research: 'verified' }`: the pin goes on following its source |
| `unknown`, none | `null` |
| `same_place` *yes* with `pin: 'ours'` | `{ location: the list's }` |

- [ ] **Step 1: Failing tests**, each run twice:
  - *here* on an imported place: the pin moves, country and region follow through `lookUp`, `research` is `verified`; `updates` has one row.
  - A wreck candidate, or a listed place, that was unclear: loaded after *here* and after *keep*.
  - OSM moves its pin later: the pin stays, `osmUnderResearch` lists `location` and one suggestion holds OSM's `latitude`/`longitude`; the run after files nothing.
  - An admin moved the pin after the owner confirmed one: the admin's stays, `keptCorrections`.
  - A later answer *unknown* takes the layer off: the pin goes back to its source's where nobody touched it.
  - A verdict of `no` with *here*: still not loaded, and listed.
  - The reset restores the confirmed pin.
  - `matchPlaces` is given the confirmed pin: a listed place moved to within 200 m is joined.
- [ ] **Step 2–4:** run and see FAIL, implement, run and see PASS (`node --test 'scripts/catalogue/*.test.mjs'`, then the database tests).
- [ ] **Step 5: Commit** — `A confirmed pin outranks every source (#236)`.

### Task 9: Positions in research, and the 98 to look at

**Files:**
- Create: `scripts/research/positions.mjs` (`positionsIn` moved here from `review.mjs`), `scripts/catalogue/disputed.mjs`, tests
- Modify: `scripts/research/schema.json`, `check.mjs`, `review.mjs`, `brief.md`, `scripts/research/README.md`, DESIGN.md §5, §10

**Interfaces — produces:**

```js
// schema.json, optional: positions: [{ lat, lon, quote, url, evidence_check }]
disputedPlaces(results) // → [{ key, name, pin, others: [{ lat, lon, km, quote, url }], note, needsReading }]
```

- [ ] **Step 1: Failing tests**: a result without `positions` is still valid; the check keeps a position whose quote is on the page and gives those figures (`positionsIn(quote)`, equal to 4 decimals), and refuses one whose quote gives others; a position in a draft moves no pin and changes no verdict; `disputedPlaces` takes an unclear result with a `position` note and a published `is_dive_site` *yes*, reads the positions from `positions`, else from the note, and says `needsReading` when neither has one.
- [ ] **Step 2–4:** FAIL, implement, PASS (`node --test 'scripts/research/*.test.mjs' 'scripts/catalogue/*.test.mjs'`). The brief asks for `positions` wherever a page prints them for the site; no result is researched again for it.
- [ ] **Step 5: Commit** — `Research says where its pages put a site (#236)`. Open PR 3.
- [ ] **Step 6 (with the owner, after the merge):** run `disputed.mjs` over the real folder. It should print **98**, about 20 with `needsReading`. Read those pages again, show him the places in tens with both pins and the distance, and record each answer with `answer.mjs --write`.

---

# PR 4 · Centres

### Task 10: A centre's facts

**Files:** Create `scripts/catalogue/centres.mjs`, `centres.test.mjs`. Modify `import.mjs`, `plan.mjs`, `reset.mjs`, `summary.mjs`.

**Interfaces — produces:**

```js
readCentreResults(dir)                  // checked against centre-schema.json; one bad file stops the run
centreFacts(result, websiteAnswer)      // → { website, phone, email, address, opening_hours, services: [], agencies: [] } | null
fillCentre(osm, facts, filledBefore)    // → { values, filled }
isProven(result, websiteAnswer)         // held · contact, or a yes; never after a no
```

Rules, each a test:

- Only `published` facts; the first of a scalar field, all of a set.
- `null` for a centre that is not proven, or answered *no*.
- A proven centre with a dead website and no answer yet: its other fields are filled, the dead address stays.
- `fillCentre`: a scalar OSM leaves empty is filled and named in `filled`; one OSM has stays; one in `filledBefore` stays research's when OSM gives another later; `services` and `agencies` are OSM's, then research's new ones, OSM's order kept.
- `centre_research:<osm id>` keeps `filled` and research's sets as its last values. It is one layer over OSM's in `E`, `T` and the reset, exactly those fields.
- A website *yes* where the held one is dead (`signs` has a found `dead_website`): `owner` layer `{ website: url }`. `leave_out` *yes*: not inserted, or `{ status: 'hidden' }`.

- [ ] **Step 1: Failing tests** for the rules, and in `plan.test.mjs`, each twice:
  - A person emptied `phone` that research would fill, before and after research filled it: stays empty, no suggestion.
  - A person's phone, OSM none, research another: the person's stays, **no suggestion**, not in the admin's queue.
  - OSM later gives another phone than research filled: research's stays, OSM's filed as a suggestion once.
  - OSM later gives the same phone: nothing.
  - A new research pass gives another phone: taken where nobody touched it.
  - A site and a centre with one OSM id each keep their own research row.
- [ ] **Step 2–4:** FAIL, implement, PASS.
- [ ] **Step 5: Commit** — `A centre's empty fields are filled from its website (#236)`.

### Task 11: The links

**Files:** Create `scripts/catalogue/links.mjs`, `links.test.mjs`. Modify `db.mjs` (`readState` reads `center_site_links`; `applyImport` writes them; `applyReset` clears those of imported places), `import.mjs`, `summary.mjs`, `db.test.mjs`.

**Interfaces:**
- Consumes: `refresh_center_sites` (Task 1), `isProven` (Task 10), `readPlaces` (`scripts/research/leads.mjs`), `matchPlaces`' comparison and `JOIN_METRES` (Task 4).
- Produces:

```js
wantedLinks({ centres, places, answers, idOf })
// idOf(key, table) → the live id in the catalogue after this run, merged_into followed, else null
// → { links: Map<centerId, Map<siteId, evidence>>, read: Set<centerId>, listed: { noSite, notProven, printed } }
planLinks(wanted, stored) // → { upserts: [{ center_id, site_id, evidence }], deletes: [{ center_id, site_id }], centers: [id] }
```

- [ ] **Step 1: Failing tests:**
  - Wanted: `goes_there` true and not `abroad`, proven centre, place `linked`, site in the catalogue. Each one missing in turn → no link, and counted under its reason.
  - A centre left out, or hidden: no links.
  - Coordinates the centre prints: a catalogue site of the same name within 200 m → linked; 300 m, or a shared name → `printed`.
  - `planLinks`: new → upsert; same evidence → nothing; other evidence → upsert; research's row no longer wanted → delete; a person's row, on or off → never in either list; a centre not in `read` → nothing.
  - Two centres merged, both with the same site → one link on the survivor, second run empty. A merged site → the survivor's id.
  - Integration: after `applyImport` `site_ids` holds the ids and the centre's stamp is the run's last one; a second run writes nothing; a person's *off* survives a third; the reset empties the lists and the next import fills them the same.
- [ ] **Step 2–4:** FAIL, implement (links after places and provenance, then `select * from public.refresh_center_sites($1)`, its ids into the final `stamp('dive_centers', …)`), PASS.
- [ ] **Step 5: Commit** — `The sites a centre goes to (#196, #236)`.

### Task 12: The whole import, rehearsed

**Files:** Modify `scripts/catalogue/README.md` (sources, answers, the order before the release), `DESIGN.md` §5, §9, §10, `scripts/research/README.md` (`answer.mjs` for the lists of `centre-review.mjs`).

- [ ] **Step 1:** On the throwaway database, with the real folder read only: `import.mjs --write`, again, `reset.mjs --write` on a marked database, `import.mjs --write`. Expected: about 450 places of other sources, 73 wrecks without a depth, 16 banned wrecks, about 1,140 links before the owner has answered; *Nothing to write* the second time; the same counts after the reset. A figure further off than the answers and new research explain is looked into before the PR.
- [ ] **Step 2:** `supabase/tests/run.sh fresh supabase/tests/center_sites.sql` on that schema. Expected: exit 0.
- [ ] **Step 3:** Open PR 4 with the counts, no names.

---

# Before the import runs

The owner's list, in this order. Nothing here is a session's to do alone.

1. *Applying #196* pasted (before PR 1 was merged) and its line in the README's log.
2. `build-others.mjs --write` and the commit in the research repository, on his word.
3. His answers: 4 places from two sources, 98 positions, 62 centres, 104 websites. What has no answer waits for a later run.
4. The list of `review.mjs` read (#109).
5. The TestFlight build with PR 1 and PR 2 installed, ponor.app and the website deployed with the credits.
6. All research finished, and **his word to run the import**, given again then.

After PR 1, the list on the centre's page is #196's other half: a board on the canvas first, then a plan of its own.

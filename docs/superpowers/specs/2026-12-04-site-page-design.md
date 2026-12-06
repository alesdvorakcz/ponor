# The site page: researched detail, sources, disputed figures (#93) — design

Issue #93, approved on the design canvas on 2026-12-04 (board `b93`, page *Work in progress*, strips 1–11).
The issue body's *Decided on the board* section is the owner's record; this document is what a builder
plans from. The board decides what its strips asked; what a frame merely shows along the way (a row's meta line, the
summary under the name) stays as the app has it today unless this document says otherwise.

## Intent

Research (#91 structure, #92 workflow, #76 import) fills a place with a description, history, what to
expect, hazards, conditions, disputed figures and the sources behind every one of them. The site page
(`/site/[id]`, `DiveSiteScreen`) shows none of it yet. This issue makes the page show it — openly sourced,
with disagreement between sources visible — and makes the same page read well for the common case at
release: **a thin place** that research has not reached (308 of 3,727 researched so far). It also brings
research's marks (unconfirmed, grave or memorial, diving prohibited) to the page and to the places a diver
picks from, and adds the region filter §10 promised from the start.

## Goals

- The page shows the rich, thin, unclear, sensitive, prohibited and offline cases as the board draws them,
  in en and cs, dark and light, checked on the iPhone simulator (#93's *Done when*).
- Every researched text carries its source numbers; every section of rows carries one *Sources* line; the
  numbered list and the credit sit at the foot.
- The rich detail is fetched when the page opens, kept on the phone, and shown offline from that copy.
  A guest reads it too (#28). Logging a dive never waits for any of it.
- The marks appear in the picker, the Sites directory and the map's place cards; an unconfirmed place
  ranks after equal matches in the picker.
- A *Region* filter on the Sites directory, and region names found by search in the directory and picker.
- *Your dives here* shows the two latest dives and opens a page of all of them.
- OpenStreetMap is credited on every site and centre page whose place came from it (#76 step 5's in-app
  half), known from a new server-authored `source` column on both catalogue tables.
- A place research found to be no dive site **but where diving is banned** is shown, marked *Diving
  prohibited*, instead of hidden (§10 already says so; the import does not).
- DESIGN.md §0.6, §5, §6, §9 and §10 updated; the server change written as an *Applying #93* section.

## Non-goals

- **Suggest a correction** — its place is decided (the top row, strip 9) and nothing of it is built here:
  #54 builds the queue, the form and the word. No placeholder, no disabled control.
- The two averages the canvas's page C draws above the dives (strip 10 left them out).
- The Map tab's own region filter and the canvas's *Filters* screen (post-release, strip 8).
- Region names in Czech (§10: English only until a column is added).
- Rendering a diver's accepted correction as a source beyond what the tolerant parser already keeps
  (#54 adds those sources).
- Any change to how research is done (`scripts/research/`); only the import reads one more thing.
- Store listing and terms credit (#15 carries #76's other half).

## Anti-goals

- **Colour on anything but depth** (§0.1). Marks are ink, a ring and a glyph; condition glyphs are the
  label's muted ink; an aggregate or range of site depth takes no band colour.
- A thin page that reads as broken or unfinished: no "Not researched yet", no empty headings, no em dashes.
- A page that states something before it knows (§10: a screen with no answer must not state one): while
  the detail is on its way, nothing is said.
- A source number that points at nothing: numbers are drawn only when the list they point to is on the
  page.
- A button that cannot do anything (the reason *Suggest a correction* is not drawn yet).

## Approaches considered (decided on the canvas)

Each strip offered options side by side; the owner's picks of 2026-12-04:

| Strip | Question | Options | Picked |
|---|---|---|---|
| 2 | How text points to sources | raised numbers · bracketed numbers · per-row numbers · one line per section | **raised numbers in texts, one *Sources* line under each section of rows** |
| 3 | Disputed figures | A a muted line under the row · B the row opens a list | **A** |
| 4 | Marks on the page | A a card under the name · B a line under the name | **A** |
| 5 | Unconfirmed in the picker | A after equal matches · B ranked as today | **A** |
| 6 | Thin page | A the credit alone · B *Not researched yet* above it | **A** |
| 7 | Offline | one drawn proposal | **agreed** |
| 8 | Region filter | A a Region pill on the Sites directory · B search only | **A, with B's search** |
| 9 | Suggest a correction | A a word in the top row · B ⋯ and a sheet · C a row at the foot | **A** (built by #54) |
| 10 | Many dives | A two latest and *All N dives here* · B every dive on the page | **A** |
| 11 | Glyphs in Conditions | A a glyph before each label · B tiles · C none | **A** |

Also agreed: the description's sources (strip 2) — the detail document gains one key, `field_sources`; the
three mark glyphs; English region names in the filter.

After the builder check (the owner's calls, 2026-12-04):

| Question | Options | Picked |
|---|---|---|
| The unconfirmed sentence is untrue for ~875 places the import marks unclear before any research (OSM took them from a directory) | one sentence true for both · two sentences told apart by the document · a card only on researched places | **one sentence for both** |
| How the phone knows a place is OpenStreetMap's | a place with no creator · **a new `source` column** · one credit line for every community place | **a new column** |
| The credit on centre pages (4,272 centres are OpenStreetMap's) | in this PR · separately | **in this PR** |
| A banned place research calls *not a dive site* is hidden by the import, against §10 | file an issue · it is right | **not hidden, fixed in #93** |

## The page, top to bottom

`DiveSiteScreen` keeps its three not-found states, its *Back*, its pick mode (*Use this site*) and its
`FlatList`. The header grows; the list is no longer the diver's dives (see *Your dives here*). In order:

1. **Top row** — *Back*, as today. (#54 adds its word on the right; nothing here.)
2. **Name** — as today.
3. **Region line** — `country · region`, mono 11.5, muted (`siteRegion`). The country is the localised
   country name (`src/i18n/countryNames.ts`), the region the `dive_regions` row's English name by the
   site's `region_id`. Either alone when the other is missing; no line when both are. **Pressing it opens
   the Sites directory filtered to that region** (48 pt target through hit slop); with no region it is not
   pressable.
4. **Summary line** — today's `formatSiteSummary` sentence (`14 dives · deepest 27.4 m · 23–28 °C`, the
   Map sheet's too), **absent at a place with no dives** instead of today's *0 dives*, as the board's thin
   and marked pages draw it. *(The owner's call, 2026-12-04, over the board's `14 dives · 2024–2026`.)*
5. **Mark cards** (strip 4) — under the name, before the description. A surface card with a 1.5 ink ring,
   a 22 pt glyph, the mark's name (600, 15) and one sentence (14/20). No colour.
   - `notice = 'prohibited'` → *Diving prohibited*, the no-entry glyph, research's `notice_text` with its
     raised numbers.
   - `notice = 'sensitive'` → *Grave or memorial*, the *i* glyph, research's `notice_text` likewise.
   - `research = 'unclear'` → *Unconfirmed place*, the question-mark glyph, and our own sentence (i18n):
     *We couldn't confirm that divers dive at this exact spot. Check with a local centre before you go.* /
     *Nepodařilo se nám ověřit, že se potápí právě tady. Než vyrazíte, ověřte si to u místního centra.*
     No numbers. It is true both of a place research could not confirm and of the ~875 places the import
     marks unclear before any research (`scripts/catalogue/values.mjs`: OpenStreetMap took them from one
     directory) — the owner's pick over the board's *The sources we read don't confirm…*.
   - A place holds one notice, but a notice and *unclear* can both hold: two cards, the notice first.
   - The notice's sentence lives in the rich document. **Before it arrives or with no copy offline the
     card shows its name alone**; the sentence appears when the document does.
6. **Description** — the compact `description`, with raised numbers from `field_sources.description`
   once the document is here.
7. **Map card** — as today.
8. **Quiet line** (strip 7) — only when the place is known to have detail (`research = 'verified'` or a
   `notice`), there is no copy on the phone and the fetch failed: one muted line, *History, conditions and sources load
   when you're online.* Nothing in its place while the fetch is still running.
9. **Conditions** (rich) — rows, each led by a 24 pt glyph in the label's muted ink (`rowGlyph`, strip
   11, as a dive's depth rows): *Visibility* (`visibility` icon) min–max in the diver's units; *Current*
   (`current`, or `current.none` for `none`) as a word — none · mild · moderate · strong · variable, an
   unknown word shown as itself (§10 store-and-flag); *Water* (new thermometer glyph) min–max in °C/°F;
   *Best months* (new calendar glyph) as a twelve-cell strip (`monthStrip`: localised initials, the
   chosen months in ink with an ink bar, the rest muted with a hairline bar; its accessibility label
   names the months). A disputed row gets its variants line (below). One *Sources* line closes the
   section.
10. **What to expect** — each highlight a text row with raised numbers.
11. **Hazards** — likewise.
12. **The site** — today's cluster (tiles, rows, prefill note) with these changes: the *Country* row goes
    (the region line says it); *Site depth* is a range `min–max` (one figure when only one is known);
    under *Suitable for* the sources' own wording (`source_level`) as a muted sentence whenever research
    found one (with no rating of ours — 14 results today — the *Suitable for* label stands with an empty
    value and the sentence under it); disputed rows get their variants line; one *Sources* line after the
    prefill note.
13. **History** — one paragraph with raised numbers.
14. **Your dives here · N** (strip 10) — the two latest dives as today's `DiveRow`s, newest first, and
    **from the third dive on** a row *All N dives here* (48 min, chevron) opening `/site/[id]/dives`.
    Absent with no dives.
15. **Sources** — the numbered list: number column 16, title (or publisher), a muted meta line
    `publisher · read {date}`, and ↗ when there is a URL; a row with a URL opens it (`openWebsite`), 56 min.
    Then **the credit** (mono 11.5 muted, hairline above): *Researched {date} from {n} sources. The texts
    are Ponor's own words.* when the document has `researched_at`; *Place data © OpenStreetMap
    contributors, ODbL.* when the place's `source` is `osm` (below); and offline with a copy, *Saved on
    this phone {date} · you're offline* (the copy's `fetched_at`).

**Every section with nothing in it is absent** — its heading too (§1, §0.6). A thin OpenStreetMap place
is therefore: name, region line, map card, *The site* with a tile or two, and the credit alone (strip 6).
A place a diver added shows no credit.

### Sources lines, raised numbers, variants

- **Raised numbers** (`sourceRef`, mono 9.5 muted, raised ~5): after the description, each highlight and
  hazard, the history and a notice sentence, from that text's own `sources`. Not buttons (§0.5's 48 pt
  floor). Their accessibility reading is *sources 1, 2, 3*.
- **A section's *Sources* line** (`sectionSources`, mono 11.5 muted, hairline above): `Sources 2 · 3`,
  the sorted union of `field_sources` over the rows the section actually shows. Absent when empty.
  Row → field keys: Visibility → `visibility_min_m`, `visibility_max_m`; Current → `current`; Water →
  `water_temp_min_c`, `water_temp_max_c`; Best months → `best_months`; site-type tiles → `site_types`;
  water-body tile → `water_body`; entry tiles → `entry`; Suitable for → `suitable_for` and `difficulty_wording`; Site depth →
  `min_depth_m`, `max_depth_m`; Wreck → `wreck_sunk_year`; Other names → `alt_name`. Altitude and
  Salinity have no research field and add nothing.
- **Numbers are drawn only while the *Sources* list is on the page** — with no document, none.
- **The variants line** (strip 3): a muted line under a row, `sources give …`, no numbers of its own (the
  section line carries them). For **a quantity's spread** — Visibility, Water — the lowest figure any
  source gives to the highest (Liberty: *sources give 10–40 m*, *23–29 °C*). For **Site depth**, whose two
  ends are separate facts, each disputed end's own span, joined by ` … ` (*sources give 5–9 m … 28–35 m*);
  an undisputed end shows its one figure. For a single value (Current, Wreck year) the figures as a list.
  A disputed **tile** field (water body) gets one muted line under the tiles naming the field. Figures go
  through the same unit formatters as the rows. *(The spread-versus-ends rule is my reading of the
  board, which draws exactly these three lines.)*

## Data: `field_sources`

The description's sources and the sources behind each row exist in a research result but are dropped by
the import: `compact.description.sources`, and each fact's `field` and `source.n`
(`ponor-research/sites/*.json`; a fact's `source.n` is the same number as in `details.sources`).

- **Server** (`supabase/migrations/20260902090800_site_research.sql`, file 9): `dive_site_details` gains
  `field_sources jsonb not null default '{}'::jsonb`, and `site_details` returns it as `'field_sources'`.
  Written to file 9 for a new project, and as *Applying #93 to a project that already has files 1–9* in
  `supabase/README.md` (an `alter table … add column if not exists` and the `create or replace function`;
  the same section carries the `source` columns, their backfill and the push lists, below).
  The owner pastes it after the merge (memory: never claim in the repo what is applied).
- **Import** (`scripts/catalogue/research.mjs`): `detailsRow` adds `field_sources`:
  `{ description: compact.description?.sources ?? [], <fact field>: sorted unique source.n of that field's
  published facts, …, suitable_for: the sources of the facts `compact.suitable_for_basis` names }`. Keyed
  by research's own field names, so the import stays dumb and the page owns which fields make a row. (Our
  rating rests on its basis facts — mostly depth, hazards and current — not on the sources' wording, whose
  own sources are `difficulty_wording`'s.) `field_sources` also joins `DETAIL_TYPES` in
  `scripts/catalogue/db.mjs`, which drives both the read-back and the insert columns — without it the key
  is never written and every run sees every row as changed. With it, `detailsDiffer` sees each stored row
  as changed once, and the next import run writes them all — **an owner's step after the SQL** (it needs
  the project's DB connection).
- **Phone** (`src/domain/siteDetails.ts`): `SiteDetails.fieldSources: Record<string, number[]>`, read as
  tolerantly as the rest (a non-object is `{}`, a non-list member is skipped, numbers through
  `sourceNumbers`). The cache stores the document as it came, so no phone migration.
- The fakes and parity checks that know the document (`src/testing/fakeSyncServer.ts`,
  `src/db/siteResearchParity.test.ts`, the catalogue testing DB) learn the key.

## Fetch, cache and the four states

A hook (say `useSiteDetails(siteId)`) owns it, and the page only reads its answer:

- On open it reads the copy (`readSiteDetails`, extended to return `fetched_at` too) and starts **one
  `site_details` call every time the page opens**, signed in or guest. *(My call: the call is one small
  RPC; checking freshness first would need a second request or a clock rule.)*
- Success → the new document replaces the copy (as `fetchSiteDetails` already does); null → the copy goes
  and the page shows no rich part; failure → the copy stays.
- **States:** *copy or fresh document* → the whole page; *fetch failed with a copy* → the whole page plus
  the *Saved on this phone* credit line; *fetch failed, no copy, researched place* → the quiet line, no
  numbers; *fetch running, no copy* → the compact part, nothing said.
- Nothing in the dive form or the picker waits for it; the page's compact part never waits for it.

## Where a place came from: `source` (the owner's call, 2026-12-04)

The credit needs to know a place is OpenStreetMap's, and the phone cannot tell: `catalogue_provenance` is
server-only, and a null `created_by` also means a departed diver's place, a place made in Studio, or a
place still only on this phone. So both catalogue tables gain a column.

- **`dive_sites.source` and `dive_centers.source`**, `text`, nullable: `osm` for a place imported from
  OpenStreetMap; null for a diver's place or the admin's. A word, stored and never checked (§10
  store-and-flag), so a later source (#122's places OSM misses, GeoNames) needs no schema change.
- **Server-authored**, exactly as #91's `research`, `notice` and `region_id` are: a pull writes it, a push
  never does, a create on the phone leaves it null (`SERVER_AUTHORED` in `src/db/catalogue.ts`, and the
  push RPCs' own lists in file 4). Every place on the phone's side of §6's parity holds it in both
  databases (`schemaParity.test.ts`), plus a phone migration.
- **Written by the import**: `osmValues` (`scripts/catalogue/values.mjs`) sets `source: 'osm'` for sites
  and centres, and the per-field rule treats it as the source's own value. The *Applying #93* SQL adds the
  columns and **backfills** them from `catalogue_provenance` (`source = 'osm'`), stamping `updated_at` so
  every phone pulls the change — once, the whole catalogue (~8,000 rows through #76's paged pulls).
- **The centre page** (`DiveCenterScreen`) gets the same credit line at its foot for an `osm` centre, the
  same component and rule as the site page (the owner's call: in this PR).

## A banned place is shown (the owner's call, 2026-12-04)

§10 says a legal ban reads *diving prohibited* and the place is not hidden, but the import hides every
place research calls *not a dive site* (`values.mjs`: `status: verdict === 'no' ? 'hidden' : 'active'`),
which today hides 5 of the 8 banned places. The import changes: **a `no` verdict hides a place unless its
notice is `prohibited`**; such a place stays `active` with `research` null and `notice = 'prohibited'`, so
the page shows the card and the picker the word. The next import run brings the five back. A test in
`scripts/catalogue/` holds it.

## Marks outside the page (strip 5)

- One word in the row's meta line: *unconfirmed* and *diving prohibited* (a grave says nothing outside its
  page). In the picker's rows and its map card (`formatPickerMeta` — after *community* / *added by you*
  on an undived row, and on a dived row too, which has neither), the Sites directory's rows (`formatSiteRow`,
  first in its line, which has no provenance word today), and the Map tab's sheet for a place the diver
  dived (its `formatSiteFacts` line). An undived mark on the Map opens the page itself, which has the
  card. #84's map marks are unchanged.
- **Ranking** (`domain/placePicker.ts`): in `'other'` an unconfirmed place sorts after confirmed places of
  the same match tier (name prefix, then name contains, then region only); `'dived'` comes first and is
  untouched, so there it is never above a place the diver dived. In `'near'` — one distance list where
  dived places mix in — an unconfirmed place sorts after every other place **at the same distance as the
  row shows it** (its rounded figure), so the list stays a distance list. *(My call: an exact tie between
  decimal distances never happens, and moving it further would make Near me lie about what is near.)* A
  prohibited place keeps its rank. The Sites directory keeps its alphabet *(my call: strip 5 asked about the picker;
  the directory is a list a diver learns the shape of, `browseCatalogue`'s own note)*.

## Regions (strip 8)

- **Reading them**: `dive_regions` is pulled already (`db/regions.ts` writes it); a live hook reads the
  live rows. A region's place count is counted over the phone's pickable sites (the catalogue is on every
  phone, §5).
- **The Sites directory** (`DiveSitesScreen`) gets a *Region* pill under its title: `Region  All ⌄` on the
  surface; pressed, it opens **Regions** — a page with *All* and its total, then every region holding at
  least one place, alphabetically, each with its count (mono figure, muted). Choosing one returns to the
  directory filtered: the list and the search narrow to it, the title's count follows, and the pill turns
  inverted (the app's `action` / `actionFg` tokens, the canvas's `sel_bg` / `sel_ink`) with the region's name and its own × (48 pt target) that clears it.
- The site page's region line opens the directory already filtered (a route param, say
  `/sites?region=<id>`).
- **Search** (`browseCatalogue`, used by the directory and the picker): a place also matches when its
  region's name contains the folded query. In the picker such a row sorts after name matches (above). It
  carries no *also called*-style note *(my call: a list of Egyptian places under* red sea *explains
  itself, and a new line would need the canvas)*.
  Local only — `search_sites` on the server is unchanged *(my call: every phone holds the whole catalogue
  since #76's paged sync)*.

## The list of a place's dives (strip 10)

`/site/[id]/dives` (`src/app/site/[id]/dives.tsx`, a new `SiteDivesScreen`): *Back*, the title *Your dives
here*, a muted line with the place's name, then every dive at the place (`divesAtSite`) as `DiveRow`s,
newest first, each opening its dive. The same three not-found states as the page.

## New drawings

From the board generator, kept in the main checkout at `/Users/alesdvorak/Sources/logbook/.superpowers/kept/issue-93/canvas/`
(gitignored, local; not in a worktree):
- `figure.waterTemp` (thermometer) and `figure.months` (calendar) — defined in `gen93.py` (into `k.ICONS`), 40-grid
  line / detail / dot roles, added to `src/components/icons/conditionIconData.ts` as data.
- The three mark glyphs (question mark, no-entry ring, *i*) — `gen93.py`'s `glyph()`, 22 pt ink — into the
  same data or a small `MarkGlyph`; builder's choice.

## Tokens and words

- New styles in `src/theme/styles.ts`, never literals: `siteRegion`, `monthStrip` (cells, bars),
  `sourceRef`, `sectionSources`, `variantLine`, `sourceRow` (+ number, title, meta), `credit`, `quietLine`,
  `noticeCard` (+ title, text), `rowGlyph`, `regionPill` (+ inverted), `allRow` — names are the board's
  where it gave one.
- i18n (en + cs): section headings (*Conditions*, *What to expect*, *Hazards*, *History*, *Sources*), row
  labels, current words, month initials and names, *sources give {v}*, the mark names and the unconfirmed
  sentence, the credit lines, the quiet line, *All {n} dives here* (plural rules), *Your dives here*,
  *Region*, *All*, *Regions*, the row meta words. The board's wording is the starting text; researched
  texts and region names stay English.

## DESIGN.md

§0.6 the page's composition and new tokens; §5 `site_details` returns `field_sources`, and the import
writes `source` and no longer hides a banned place; §6 the rich layer's new key and the `source` column on
both catalogue tables; §9 #93 done; §10 the decisions above, each marked owner's or session's call — at
least: the unconfirmed sentence, `source` over a null creator, the centre credit, the banned place shown,
the variants rule, a fetch on every open, the directory keeps its alphabet, region search is local, Near
me's tie by the shown distance, the summary line kept, the quiet line only where detail is known to exist.

## Testing

- Domain: `parseSiteDetails` with `field_sources` (well-formed, malformed, absent); the section-sources
  union; the variants line (spread, ends, single values, units); the region line; picker ranking with
  unconfirmed and region-only matches; `browseCatalogue`'s region match; region counts.
- Import: `detailsRow`'s `field_sources` from a result (published facts only, sorted, unique; description
  from the compact part; `suitable_for` from the basis facts) — `scripts/catalogue/research.test.mjs`;
  `source: 'osm'` from `osmValues` for sites and centres; a `no` verdict with a `prohibited` notice stays
  active. The SQL (the new columns, the backfill, the function, the push lists) against the throwaway
  Postgres the catalogue tests already use, and the parity tests for the new columns.
- Screens: the page's rich, thin (OSM, researched with one source, a diver's own), each mark, both marks,
  offline with a copy, offline without, loading; the dives list; the directory's pill, the Regions page,
  a filtered list and its ×; the centre page's credit for an `osm` centre and none for a diver's.
- CI's exact checks. Then the simulator in en/cs, dark/light: Liberty-like rich data, a thin place, the
  marks, offline both ways (screenshots on the `pr-screenshots` branch as before).

## Left to the builder

The hook's and components' names and files; how Regions hands its choice back (route param, the
`placePick` registry pattern, or `router.dismissTo`); how a raised number is drawn in React Native (a
nested `Text` cannot be offset reliably on iOS — find what renders right on the simulator); the variants
line's list joiner; how a source with no title and no publisher reads; the region line's press feedback;
how the import's per-field rule (`plan.mjs`) treats `source`, a key the stored `last_values` do not hold
yet, so the first run after the backfill changes nothing it should not.

## After the merge

The owner pastes *Applying #93* (columns, backfill, function), then the import runs once: it writes
`field_sources` and brings back the five banned places. A TestFlight build after that shows it on a
phone. The settled board moves from *Work in progress* to page C (*Finding things*), and the Reference
card's note goes.

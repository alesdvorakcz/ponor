# Site research: the data structure — design (issue #91)

Agreed with the owner on 2026-12-01 in #91's session. Issue #91's body holds the scope; the research
design it came from (#76's session, 2026-11-30) is summarised in DESIGN.md §5. This file adds what a
builder needs beyond them.

## Intent

OpenStreetMap gives Ponor's catalogue mostly a name and a point. Each site is therefore researched on
the web, one by one, every fact with its source (#92), and the site page shows the result (#93). This
issue fixes **the shape that research lands in**, before release, because part of it changes what every
phone stores and syncs. Research runs before and after the release; the structure must not need to
change under it.

## Goals

- Four compact columns on `dive_sites`, synced to every phone: `region_id`, `min_depth_m`, `research`,
  `notice`; and a small synced list of curated dive regions, `dive_regions`.
- A rich row per researched site on the server, readable by guests and signed-in divers one site at a
  time, and cached on the phone so a page opened once works offline.
- Server-only tables for provenance, facts and review notes.
- `push_changes` changes a column only when the pushed row carries its key, on every table it writes.
- Proven on a throwaway Postgres; an *Applying #91* block the owner pastes.

## Non-goals

- The site page and its states (#93), the region filter (a canvas board first), any screen at all.
- The research workflow (#92) and the import (#76 step 3). The rule that gives a place the region of a
  neighbour within about 25 km goes with the import: the region list is empty until research fills it.
- Suggestions for the researched detail. They go through #54's queue and #93's page (below).
- Review of new places before they go public: #54, rewritten on 2026-12-01.
- Translated region names. English only, like the researched text, until a column is added for them.

## Anti-goals

- **An old build blanks a column it does not know.** That is the bug the key rule exists for.
- **A new build blanks a value the server set.** A diver's own site with an unsent edit still holds
  `region_id = null` on the phone; if push wrote that column, the edit would wipe research's region.
- **The research layer can be downloaded whole** by anyone holding the publishable key.
- **A rich field the phone does not know yet is lost or crashes a screen.** The rich document grows
  after release (species, #45), and builds already in the store must survive it.
- **A sync fails over a value.** Caps cut, they never refuse (#59); no CHECK, no enum (§6).

## The owner's calls (2026-12-01)

- **The rich layer is never written by phones.** The community *suggests* changes to it and the admin
  decides (option A). A place a diver adds starts without researched detail; it gains it through accepted
  suggestions or research the admin runs at review. Accepted diver content is sourced like research: a
  source of `kind: diver`, shown anonymously.
- Separately, and recorded on #54: a new place is reviewed before it goes public, a *Share with the
  community* switch keeps a place private, trusted divers skip review (automatically after 3 approved
  places), and sharing a place in review with a buddy waits for buddy tagging (§9's shelf).

## Approaches considered

**Who writes the new compact columns.**
1. Push writes all four, protected by the key rule. Rejected: the key rule protects only against a build
   that does not know a column. A new build's dirty copy of a site knows `region_id` and holds a stale
   null, and would overwrite what research set.
2. **`region_id`, `research` and `notice` are server-owned, like `status`** (chosen). Push ignores them;
   the import and the admin write them. Only `min_depth_m`, a fact a diver also types, is pushed.

**How the key rule is enforced.**
1. A `case when payload ? 'col'` per column. Not possible in `on conflict do update`, which sees only
   `excluded` and the target row, not the payload.
2. Update existing rows, then insert new ones. Rejected: an update RLS hides affects no row silently,
   where today a push of somebody else's site raises — a change of behaviour nobody asked for.
3. **Lay the pushed keys over the row the server holds** (chosen): the `incoming` set of each upsert
   becomes `held || pushed`, so an absent key carries the held value into `excluded` and the existing
   `do update set col = excluded.col` writes it back unchanged. An explicit `null` still clears; a new
   row behaves as today. One mechanism for all seven pushed tables.

**How the phone keeps the rich row.**
1. A device table mirroring its columns. Rejected: every new rich field would need a phone migration,
   and a build without it would drop the field.
2. **One JSON document per site, as the RPC sent it, parsed tolerantly when read** (chosen).

**How guests read the rich row.**
1. A SELECT policy for `anon` on the table. Rejected: PostgREST would then serve the whole table to
   anyone with the publishable key (§5's stance on scraping).
2. **A `security definer` function that returns one site's document** (chosen). The table has RLS on,
   no policies and no grants. It is the second definer function after `delete_account`.

## The structure

### Compact — `dive_sites`, synced by `pull_changes`

| Column | Type | Written by | Meaning |
|---|---|---|---|
| `region_id` | `uuid references dive_regions` | import, admin | The place's dive region from the curated list. Shown as *country · region*. |
| `min_depth_m` | `double precision` | phone, import, admin | The shallowest depth of the site; pairs with `max_depth_m`. |
| `research` | `text` | import, admin | `verified` · `unclear` · null (not researched). |
| `notice` | `text` | import, admin | `sensitive` · `prohibited` · null. |

All nullable; vocabulary words are stored, never checked (§10's store-and-flag). `research` and `notice`
take #59's vocabulary cap (40) in file 8's trigger. The researched description goes into the existing
`description` column. Whoever writes a server-owned column outside a push (the import, the admin in
Studio) stamps `updated_at = now()` in the same update, or no phone pulls it — there is no trigger,
by §6's rule.

### `dive_regions` — synced to every phone, pulled only

`id uuid` · `name text` (English) · `countries jsonb not null default '[]'` (the country codes
`dive_sites.country` holds) · `created_at` · `updated_at` · `deleted_at`. Readable by `authenticated`,
written by the import and the admin; `push_changes` does not take it (an unknown table there). On the
phone it is a plain table with no dirty flag, applied on pull by `updated_at` and cleared at sign-out
with the rest of the catalogue.

### Rich — `dive_site_details`, server-owned, one row per researched site

| Column | Type | Content |
|---|---|---|
| `site_id` | `uuid primary key references dive_sites` | |
| `history` | `jsonb` | `{ text, sources }` or null; text ≤ 600 |
| `highlights` | `jsonb not null default '[]'` | up to 6 `{ text, sources }` |
| `hazards` | `jsonb not null default '[]'` | up to 6 `{ text, sources }` |
| `visibility_min_m`, `visibility_max_m` | `double precision` | |
| `current` | `text` | `none` · `mild` · `moderate` · `strong` · `variable` |
| `best_months` | `jsonb not null default '[]'` | integers 1–12 |
| `water_temp_min_c`, `water_temp_max_c` | `double precision` | |
| `variants` | `jsonb not null default '[]'` | `[{ field, values: [{ value, sources }] }]` — `field` names a compact or rich field (`max_depth_m`, `wreck_sunk_year`, `visibility_max_m` …), `value` a number or a word |
| `source_level` | `jsonb` | `{ text, sources }`: the sources' own difficulty wording |
| `notice_text` | `jsonb` | `{ text, sources }`: the sentence behind `notice` or `research = unclear` |
| `sources` | `jsonb not null default '[]'` | `[{ n, kind, url, title, publisher, read_at }]`, numbered from 1; `kind` is `wikipedia` · `wikivoyage` · `official` · `article` · `dive_center` · `directory` · `diver` · `other`; a `diver` source has no URL |
| `researched_at` | `timestamptz` | |
| `research_version` | `integer` | the brief/schema version that produced it |
| `created_at`, `updated_at` | `timestamptz` | |

`sources` in every `{ text, sources }` are the `n` of entries in `sources`. The limits above are #92's
import schema's to enforce; the table has no trigger, because no phone writes it.

**`site_details(p_site_id uuid) returns jsonb`** — `security definer`, `set search_path = ''`, volatile
(as every function a client calls). It returns one object, or null when the site has no row:

```json
{ "site_id": "…", "history": { "text": "…", "sources": [1, 2] } | null,
  "highlights": [ … ], "hazards": [ … ],
  "conditions": { "visibility_min_m": 15, "visibility_max_m": 25, "current": "variable",
                  "best_months": [], "water_temp_min_c": 22, "water_temp_max_c": 28 },
  "variants": [ … ], "source_level": { … } | null, "notice_text": { … } | null,
  "sources": [ … ], "researched_at": "2026-11-30T…Z", "research_version": 1,
  "updated_at": "2026-12-01T…Z" }
```

Every key is named in the function, never `to_jsonb(row)`: a column added to the table later stays
private until someone adds it to the document on purpose. Timestamps go out through `iso_z`. Granted
to `anon` and `authenticated` by name, on purpose: guests read researched detail (#28). It reads
`dive_site_details` alone, by its one argument.

### Server-only — never sent to a phone

- **`catalogue_provenance`**: `source text` (`osm` · `research`) · `source_id text` (`node/…`, or our
  site id for a place with no OSM id) · `place_table text` (`dive_sites` · `dive_centers`) ·
  `place_id uuid` · `last_values jsonb not null default '{}'` · timestamps; primary key
  `(source, source_id)`, index on `place_id`. #76 step 3 writes it; its per-field rule (ours unchanged
  → take the source's; ours changed → keep ours; both → a suggestion) covers research reruns, and so
  protects accepted suggestions.
- **`dive_site_facts`**: `id` · `site_id → dive_sites` · `field text` · `value jsonb` · `source jsonb`
  (`{ url, title, publisher, kind, read_at }`) · `evidence text` (≤ 25 words) · `evidence_check text`
  (`found` · `not_found` · `unchecked`) · `research_version` · `researched_at` · timestamps; index on
  `site_id`. Read by the admin (#56); quotes are evidence, never content.
- **`dive_site_review_notes`**: `id` · `site_id → dive_sites` · `kind text` (`identity` · `conflict` …)
  · `note text` · `status text not null default 'open'` · timestamps; index on `site_id`.

All three have RLS on, no policies and no grants; the owner's role (Studio, the import) reads and
writes them. Being server-only, they can change after release without touching a phone.

### The key rule in `push_changes`

Every upsert's `incoming` set becomes the row the server holds with the pushed keys laid over it:

- private tables (`dives`, `certifications`, `gear_items`, `dive_samples`): `jsonb_populate_record`
  over `coalesce(to_jsonb(held), '{}') || pushed.value`, `held` left-joined by id (by `auth.uid()` for
  `profiles`);
- community tables: `coalesce(public.sync_site(to_jsonb(held), held.location), '{}') || pushed.value`
  as the payload the upsert already reads key by key.

`held` is read under the caller's RLS, so a row the caller cannot see behaves as today. The rest of
each upsert is unchanged. `sync_reject_unknown_keys` and the arrival recheck run on the raw payload,
as before.

### The phone

- Drizzle migration 0014: the four `dive_sites` columns, `dive_regions`, and `site_details_cache`
  (`site_id` primary key · `document` text, the RPC's JSON as received · `fetched_at`). The cache is
  device-only and survives sign-out (public data, nobody's account).
- `region_id`, `research`, `notice` join the catalogue's server-authored fields, so a create cannot set
  them.
- Regions are applied on every pull and wiped at sign-out.
- 0014 also forgets the pull watermark and stamps every clean site at the epoch, so the first pull on
  the new build is a full one: an old build that kept syncing after the paste dropped the new columns
  and the region list, and a delta pull would never send them again (found in the final review).
- `fetchSiteDetails` calls the RPC (as a guest too), stores the answer or forgets the site when the
  server has none, and returns the parsed document; `readSiteDetails` reads the cache. The parser keeps
  what it understands and skips the rest, item by item.

### Applying #91

One transaction, before the build that has #91: file 2 (creates `dive_regions`; the rest is a no-op),
the `alter table dive_sites add column if not exists …` lines, file 3, file 9, file 8, file 4. A build
from before #91 keeps syncing after it: it ignores the new keys and table on pull, and its pushes no
longer blank anything. The new build needs the paste first, or its pushes are refused for unknown
columns and its pulls for missing ones.

## Left to the builder

The exact parity assertions; the wording of the SQL comments; the throwaway harness; how the fake sync
server models the RPC.

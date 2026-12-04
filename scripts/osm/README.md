# OpenStreetMap dive centres and sites (#76)

Tools for seeding Ponor's catalogue from OpenStreetMap. This folder holds the measurement (#76
step 1) and the tag → field mapping (step 2), implemented in `map.mjs` for sites (#92) and centres
(step 3), so that site research and the import share it. The import itself, and its reset, are in
`scripts/catalogue/` (step 3). DESIGN.md §5 records what the numbers decided.

## Measure

```bash
node scripts/osm/measure.mjs                       # fetch from Overpass, 2–3 minutes
node scripts/osm/measure.mjs --input saved.json    # read a saved Overpass response
node --test 'scripts/osm/*.test.mjs'               # the classifier's and the script's tests
```

- `dive-features.overpassql` asks Overpass for every element that could be a dive place:
  dive centres and dive shops, anything with a diving `sport` or a `scuba_diving*` key, and
  every charted or historic wreck.
- `classify.mjs` sorts each element into one of four classes:
  - **`centre`**: `amenity=dive_centre` or `shop=scuba_diving`. Also any element with a
    key for what a centre sells or teaches (`scuba_diving:courses`, `:rental`, `:filling`,
    `:air_filling`, `:nitrox_filling`, `:repair`, `:education`, `:organization`). Also a
    diving element that is a club, shop, office, craft, sports centre, hotel or guest house,
    or that carries a phone, an email or a street address, unless it is an attraction or a
    natural feature. A pool counts only when it is tagged as a dive centre or shop itself.
  - **`site`**: a place tagged for diving. Pools are left out.
  - **`wreck_candidate`**: a named wreck that has no diving tag, **with a charted depth
    of 40 m or less**. It is imported only when research confirms that divers go there.
    Named wrecks with no depth tag at all (about 1,575) are left out: most are charted
    hazards or hulks on a shore, and a wreck that divers visit tends to carry a depth or
    a diving tag.
  - **`skip`**: everything else, such as springboard diving (`sport=diving`), pools, and
    wrecks that are unnamed, deeper than 40 m or have no charted depth.
- Only named elements become rows. The size estimate builds each row with `pull_changes`'
  keys.

**2026-11-30** (OSM data as of 12:50 UTC):

| | Rows |
|---|---|
| Dive centres | 4,272 (+335 unnamed, left out) |
| Dive sites | 3,726 (+453 unnamed, left out) |
| … from OSM's bulk import of dive-links.com | 892 |
| … with a Wikipedia or Wikidata link | 152 |
| Charted wreck candidates, research decides | 178 |
| **Catalogue** | **7,998 rows: 3.7 MB as pull JSON, 0.53 MB gzipped** |

## Tag → field mapping

The rule throughout: **a field with no clean mapping stays empty rather than guessed**
(§6). Research fills it later, with sources.

### Both tables

| Field | OSM tags, first that holds | How |
|---|---|---|
| `name` | `name`, `scuba_diving:name`; `name:en` | as written, trimmed. A name with a letter of another script than Latin gives way to `name:en` when that is in Latin letters (#120). Elements without a name are not imported. |
| `location` | a node's `lat`/`lon`; a way's or relation's `center` | as given |
| `country` | — | from the position at import time. `addr:country` is only a cross-check. |
| `description` | `description` | as written. Research rewrites a site's description from all its sources. |

### Sites (`dive_sites`)

| Field | OSM tags | How | Empty when |
|---|---|---|---|
| `alt_names` | `name` when `name:en` took its place, then `alt_name`, `name:en`, `loc_name`, `int_name`, `short_name`, `old_name`, `official_name` | split on `;`, drop any that folds to the name, dedupe, cap as #59 sets | none of these |
| `max_depth_m` | `scuba_diving:maxdepth`, `scuba_diving:depth`; on a wreck also `depth` | a number with or without `m`/`metres`; a range (`5-30`, `8,24`, `15;30`) gives the larger figure; feet × 0.3048 | `>50`, a negative value, anything else |
| `entry` | `scuba_diving:entry` (split on `;` `,` and *or*); `scuba_diving:entry:<x>=yes` | `boat` → boat; `shore`, `stair(s)`, `steps`, `pier`, `ladder`, `stone(s)` → shore | other values |
| `site_types` | `scuba_diving:type` (split on `;` and `,`), `scuba_diving:type:<x>=yes`, `historic=wreck` / `seamark:type=wreck`, `natural=reef` | wreck → `wreck`; reef, `reef:sand`, `artificial_reef` → `reef`; wall → `wall`; drift → `drift` | other values (sea, attraction, training, rocks, sharks …) |
| `water_body` | `water=lake\|pond\|reservoir\|basin`; `water=river`; `water=quarry` or `landuse=quarry` or type `quarry`; `natural=cave_entrance`; `natural=reef` | → `lake`; `river`; `quarry`; `cave`; `ocean` | everything else; research decides `ocean` |
| `altitude_m` | `ele` | a number in metres | not a number |
| `wreck_name` | as `name` | when the site is a wreck | |
| `wreck_sunk_year` | `wreck:date_sunk` | its four-digit year (`1942`, `2006-08-12`, `9 June 1940`) | no year in it |
| `salinity` | — | follows `water_body` (#53) | |
| `suitable_for` | — | research derives it from facts by §6's definitions; `scuba_diving:difficulty` is only a lead | |
| `min_depth_m`, `region_id` | — | research. A depth range's smaller figure is a lead for it. | |

### Centres (`dive_centers`)

| Field | OSM tags | How |
|---|---|---|
| `website` | `website`, `contact:website`, `url` | as written |
| `phone` | `phone`, `contact:phone` | as written, several numbers kept |
| `email` | `email`, `contact:email` | as written |
| `address` | `addr:full`; else `addr:street` (or `addr:place`) + `addr:housenumber`, `addr:postcode` + `addr:city` | one line, e.g. *Harbour Road 12, 12345 Seatown* |
| `opening_hours` | `opening_hours` | as written, in OSM's syntax |
| `services` | `scuba_diving:courses` or `:education` → `courses`; `:rental` → `rental`; `:air_filling` or `:filling` → `air`; `:nitrox_filling` → `nitrox`; `:trimix_filling` → `trimix`; `:repair` → `repair` | only when the value is `yes` |
| `agencies` | `scuba_diving:organization`, split on `,` `;` `/` | PADI, SSI, CMAS, NAUI, BSAC, RAID, GUE, IANTD by name; SDI or TDI → `sdi_tdi`; anything else → `other`, once |

### Kept as leads for research, not imported as values

- A `source` that names dive-links.com marks a place as **unverified** until research confirms it
  from other sources. dive-links.com itself is never a source.
- `verified=no`, `scuba_diving:difficulty`, `scuba_diving:dangers:*`,
  `scuba_diving:type:night`, `wikidata` / `wikipedia`.

# On this dive — design (issue #63)

Approved by the owner on 2026-11-30 on the design canvas (*Dive app design system*, page *Work in progress*,
board *On this dive*, strips 1–5), with option A in both open picks. Issue #63's body records the same
decisions for the public tracker. This file adds what a builder needs beyond them.

## Intent

A site's types say what the place offers; a dive says what it included. Night and training belong to one
dive, never to a place. And since #6's tiles, the place's own water body, salinity and entry make the form
about three times taller while they are almost always just the site's answer — so they fold away.

## What the diver sees

**Form** (strips 1–4)
- *On this dive*, under Date · Site · Centre, always in view: the picked site's own types, then Night and
  Training, as #6's tiles, multi-select, none pre-selected. Editing a dive also shows any stored type the
  site no longer lists. *+ Other features* adds the other types below a muted line, *Not listed for this
  site*, so nothing above moves. With no site the set is Night and Training, and *+ Features* adds all nine.
- Night is preset on a new dive once it has a time in and its site has a position: night when the time in
  is after sunset or before sunrise at that place on that date. A caption under the set says why while the
  rule chose it (*Night: after sunset, 20:15*); touching the Night tile stops the rule for this form.
  Editing a stored dive never flips it.
- Training shows a *Course* text row under the set, and moves the `guide` row up beside it labelled
  *Instructor*. Training, course and guide carry to the next dive with the return mark; a selected carried
  tile shows the mark in its top-right corner. Clearing Training drops the course and puts the guide back
  under *People*.
- *Water & entry* folds: with a site picked and the group's values untouched, the group header shows the
  water body and the entry (*Ocean · Boat*) with *from the site* under it, closed, whatever the remembered
  open state. A site with several ways in fills no entry, and an *Entry* tile row offering only the site's
  ways in sits under the closed header; it stays after a pick. Touching any value in the group, or
  opening it, ends the fold for this form.
  *As built:* the fold ends only when a value stops matching the site, and closing the group again brings
  the summary back (DESIGN.md §10).

**Detail** (strip 5)
- *On this dive* cluster under the map card, the profile card and the *Imported from* row, before
  *Conditions*: tiles with icon and word only, then *Course* and *Instructor* rows. With Training, the
  guide leaves *Equipment & people*.
- *Altitude* row in *Site & centre*, after *Site*, when the site's altitude is 300 m or more: the
  table-mountain glyph leading, value in plain ink, the units the site page already uses.

## Data

- `dives.features`: JSON-array token set, NOT NULL, default `'[]'`, like `equipment`. Tokens: the nine
  site-type tokens (`wreck reef wall pinnacle canyon swim_through muck drift blue_water`), `night`,
  `training`. No enum or CHECK; unknown tokens are kept and never shown (§10 store-and-flag).
- `dives.course`: nullable text. Saved only while `training` is in the set; dropped on save otherwise.
- Carry-over: `course` carries; `features` carries its `training` token only (site types and night are
  fresh). `guide` already carries.
- Sync: both columns in server file 2 (table) and file 4 (`push_changes` insert and update lists),
  through the parity tests; `pull_changes` returns them through `sync_row(to_jsonb(row))` as it does every
  column. Server README gains *Applying #63*: two `alter table … add column if not exists` lines, then
  file 4, then the build. A pre-#63 build keeps syncing; a dive it saves resets both columns.
- Exports: CSV gains `features` (words, as `equipment`) and `course`; the JSON export carries both.
- Import writes `[]` and null.

## Sunrise and sunset

A dive stores a local date and `HH:MM`, never a zone, so the site's zone is looked up from its
coordinates with `@photostructure/tz-lookup` (11.8.0, CC0, pure JS, ~75 KB, no native rebuild), and the
zone's offset at that instant comes from `Intl.DateTimeFormat(…, { timeZone }).formatToParts`. Sunrise
and sunset come from NOAA's solar-position formulas (zenith 90.833°), computed for the calendar date at
the site. No sunrise or no sunset that day (polar), an unknown zone, or `Intl` refusing it: no preset.
Longitude alone was rejected: it is an hour off in a Croatian summer, exactly at dusk.

## Approaches considered

- **Detail placement** — A, its own cluster (picked); B, tiles inside *Conditions* (rejected: the night and
  the wreck read as the day's weather).
- **Several ways in** — A, Entry asked under the closed group (picked); B, the group opens as today
  (rejected: it is the tall group #63 folds).
- **Night's zone** — bundled zone lookup (picked); the device's zone (wrong for a dive logged at home);
  longitude (an hour off at dusk).
- **Storage** — one token set for types, night and training (picked, as `equipment`); booleans per tag
  (rejected: nine site types would be nine columns and a schema change per new type).

## Left to the builder

Component boundaries inside the form (a new file for the set is expected; `DiveFormScreen.tsx` is
already 3,600 lines), test fixtures, exact style names (tokens only), and the order of the work.

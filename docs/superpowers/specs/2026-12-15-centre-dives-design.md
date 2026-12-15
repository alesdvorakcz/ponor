# A centre's page lists your dives as a site's page does (#166): design

2026-12-15 · the owner's call at board b166, recorded in the issue. This file is how it gets built.

## Intent

A centre's page lists every dive the diver made with the centre, however many. The owner wants the page simple and the same as a site's page (#93): the two latest dives, then a row to a page with all of them. The line under the name keeps its words (count, deepest, water) and, as on a site's page, is absent at a centre with no dives.

**Not here:** the canvas's figures with the centre (the number of sites, the first and the last dive) and *Sites you dived from here*. Both were dropped at the board. The sites a centre goes to are #196.

## Approaches

- **A · One section and one page for both kinds (taken).** The site page's *Your dives here* section and `SiteDivesScreen`'s body become two shared components. The site page and the centre page each find their own place and dives and keep their own not-found states. One drawing of the rule means the two pages cannot drift apart.
- **B · Copy the site's section and page into the centre's files.** Fewer files change, but one rule is written twice, the defect §4.1 names.

## The parts

**`PlaceDivesSection`** (`src/components/place/PlaceDivesSection.tsx`). It takes the dives, their numbers and shapes, a title, the *All* label and where *All* goes. It draws the title, the first `DIVES_SHOWN` (2) rows, and from the third dive on the row ending in › (`showsAllDivesRow`). It draws nothing for no dives. The site page draws it as it does today.

**`PlaceDivesPage`** (`src/components/place/PlaceDivesPage.tsx`). It draws *Back*, the title, the place's name in the muted line, the logbook's error when there is one, and every dive as the logbook's rows, newest first. It is `SiteDivesScreen`'s body. `SiteDivesScreen` keeps its lookup and its not-found states and draws its body with this component.

**The centre's page** (`DiveCenterScreen`):
- After *Services*, the section *Your dives with them · 7*, whose *All 7 dives with them ›* row opens `/center/[id]/dives`.
- The `FlatList` of every dive goes. The page becomes a `ScrollView` as the site's is, with the OpenStreetMap credit still at its foot.
- The line under the name is today's, **absent for a centre with no dives** (`diveSummaryShown`), as on a site's page.

**`CenterDivesScreen`** (`/center/[id]/dives`, a bare re-export under `src/app`, as `/site/[id]/dives` is):
- Every dive with the centre (`divesWithCenter`), drawn by `PlaceDivesPage` with the title *Your dives with them* and the centre's name under it.
- Its not-found states follow the centre page's: a catalogue that could not be read, a centre this phone does not hold, and nothing said while the read is pending.
- *Back* returns to where it came from, or to `/center/[id]` from a cold link.

**Words** (`centre.*`):

| | English | Czech |
|---|---|---|
| Section title | *Your dives with them · 7* | *Vaše ponory · 7* |
| Row under the section | *All 7 dives with them* (one dive: *1 dive with them*) | *Všech 7 ponorů s nimi* (*Všechny 3 ponory s nimi*, *1 ponor s nimi*) |
| Title of the page of every dive | *Your dives with them* | *Vaše ponory* |

The plural forms are as the site's (`site.allDivesHere`). `place.yourDives` goes if nothing else uses it.

**The rail:** `center/[id]/dives` keeps *New dive*, as `site/[id]/dives` does (`rail.test.ts`).

## What holds it

- **The centre page:**
  - two dives show two rows and no *All* row;
  - seven dives show two rows, the *All 7* row, and its push to `/center/nautica/dives`;
  - no dives show no line, no title and no rows;
  - the OpenStreetMap credit is still at the foot.
- **The site page's own tests pass unchanged**, through the shared section and page.
- **`CenterDivesScreen`:**
  - it shows every dive with the centre and no other dive;
  - each not-found state;
  - *Back* on a cold link.
- **`pressableParity`** names the new page as a list, as it does `SiteDivesScreen`.
- **On the simulator or on the web:** a centre with three dives or more, dark and light, English and Czech.

## Records

- **DESIGN.md §0.6:** a centre's page ends as a site's does, with the two latest dives and a page of them all, and has no line at no dives.
- **DESIGN.md §10:** the owner's call, what was dropped and why, and #196.
- **After the merge:** board b166 moves to page C, and strip 12 is redrawn as built from the merged commit without the dashed #166 target (`issue-37/canvas/gen_c.py`, `centre_targets`).

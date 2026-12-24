# Log a dive from a place (#157): design

2026-12-24 · the look is the owner's, approved on board b157 and recorded in the issue's *Decisions*. This file is how it gets built.

## Intent

A diver looking at a site or a centre, on the map or on its page, logs a dive there with one press. Today they go to Dives, press +, and find the same place again by name.

**Not here:** a control in the Sites and Centres directories, on a dive's page or in the picker; any change to what + does.

## Approaches

- **A · The place is part of the form's seed (taken).** The route carries the place's id (`/dive/new?site=<id>`, `?center=<id>`), and the form reads the place and seeds it with carry-over. An untouched form stays untouched, so Cancel asks nothing. The address works on its own: a browser's reload keeps the place.
- **B · The form opens as from +, then picks the place as if by hand.** It reuses the pick's code, but the form counts as changed from the start, so Cancel would ask about a dive nobody wrote. The pick would also race carry-over, which lands after the form opens.
- **C · The screen that opens the form hands it ready values**, as the picker hands back a pick. That lives in memory only: a reload in a browser would lose the place.

## The parts

**The far rule** (`src/domain/logFromPlace.ts`, pure). Given where the last dive was and where the pressed place is, it says whether the other place carries. More than 100 km apart (`distanceKm`): no. Either one unknown: yes. The last dive was where its site is; with no site, or a site with no position, where its centre is.

**The form** (`DiveFormScreen`, create mode only):
- The pressed place goes into the seed's values over carry-over's, with no return mark, also when the last dive was at the same place.
- A pressed site fills in its water, salinity and one way in by the pick's own rule (`siteDefaultFills`), inside the seed. What it doesn't know stays carried, with its mark. If the diver later clears or changes the site, those rows fall back to carry-over, as after any pick.
- Far away, the other place is left out of what is carried, and so has no mark.
- The form opens at once, as it does today. Carry-over and the place land together, once the dives, the place and the last dive's place have been read, so a centre never shows and then disappears.
- What the diver does in the form wins over a later reseed (a newer dive arriving by sync, the units), as today. Once they pick another place, the pressed one does not come back.
- An id this phone does not hold (deleted, merged, never pulled) opens the form as from +.

**Leaving.** Cancel and Save already go back to the screen beneath, which is the place. Only a form opened straight from its address has nothing beneath it: it then lands on the place's page rather than on Dives.

**The map's sheet** (`MapScreen`):
- The pill is the screen's own `MapPill` with no ›, in one row after *Site page* or *Centre page*. A screen reader hears the place's name with it.
- **The sheet stays open after a first dive at a site.** The site's mark then changes from the catalogue's to the diver's own, which today closes the sheet. The selection moves to the diver's mark for the same site when that mark is on the map.

**The two pages** (`DiveSiteScreen`, `DiveCenterScreen`): the footer that now stands only while picking stands always, and holds *Use this site* while picking and *Log a dive* otherwise. A page with no place to show has none.

**Words.** The button uses `dives.logDive`. New: the pill's *+ Log a dive* / *+ Zaznamenat ponor*, and what a screen reader hears (*Log a dive at …* / *Zaznamenat ponor na místě …*).

## Two calls of mine to check

- **From a far centre the water still carries.** The site stays empty, but *Ocean*, *Salt* and *Boat* from the last dive carry with their marks, because the board says everything else carries. Picking the site then sets them.
- **A last dive with no site is measured from its centre.** The board names only the site.

## What holds it

- **The far rule:** just under and just over 100 km, across the 180° line, a missing position on either side, a last dive with a centre only.
- **The form:** from a site and from a centre; the same place as the last dive; near and far; no dive before; an unknown id; the site's water over the carried one; a reseed before and after the diver has picked another place; Cancel asks nothing until something is changed; what Save stores.
- **The map:** both kinds of sheet open the right address; the sheet is there after saving, on the diver's own mark.
- **The pages:** the button in every state (public, in review, only yours, guest), *Use this site* alone while picking, nothing when the place is not found.
- **From +:** the existing form tests pass unchanged.
- **On the simulator**, dark and light, English and Czech: map → form → Save and Cancel; both pages; the form from a near and a far place. **In a browser:** a reload on the form keeps the place; a wide window's card.

## Records

- **DESIGN.md §2.1:** the exception for a far place. **§0.6:** the pill, and the button at the foot of a place's page. **§3:** the sheet. **§10:** why the two places have different controls, why 100 km, what was not picked.
- **The canvas**, when this merges: b157 moves to its group's page, and strips 09 (map) and 12 (site page) are redrawn as built.
- **#22:** this comes off *not in v1*, since the release is built from `main`.

# The map's first look (#158) — design

Issue #158, with the owner's decisions in its body (*Settled on the design canvas*, 2026-12-13: 1 B, 2 B, 3 A, 4 A, 5 A).
The canvas board `b158` (*Work in progress*) is the visual target. This document says how it is built.

## Why

Someone with no dives opens the Map tab and meets a sentence, although the catalogue's 3,733 sites are there for everyone.
On `ponor.app` that is where a stranger looks for places. And a look at three sites takes three trips to three pages.

## Goals

- The map opens on the catalogue, signed in or not: around the diver when the location is already allowed, else on Europe,
  Africa and the Red Sea. A logbook with dives opens on its own places, as today.
- On a first visit the map stands at once, says that the places are on their way, and fills in.
- A tap on any mark opens the sheet, and the sheet leads to the page.
- A switched-off layer stays off.

## Non-goals

- Logging a dive from the map (#157), a button that finds the diver (#159), a new home for *All sites* and *All centres*
  (#160), a control that asks for the download again (#106), pages for search engines (#181).
- The pickers' maps and the admin's. They keep their own cards and draw every mark as now.
- The false *your next sync brings them down* in the directories and the pickers during a first download. What this issue
  builds can tell them; saying it there is #106's board.

## Anti-goals

- Opening the map raises the system's location question.
- The camera moves by itself after the map is on screen, other than to bring a pressed mark out from under its sheet.
- The whole world for a diver with a logbook, because the catalogue is now among the marks.

## Approaches considered

1. **How the screen knows a first download is running.** (a) **The sync engine tells a small store in memory, and the stored
   watermark says whether a download ever finished** — *picked*. The engine is the one place that knows a cycle started,
   ended or failed. (b) Only the database: the stored page position says a download began, but not that it failed or that it
   runs now. (c) A row in `sync_state` written at every start and end: a write for a fact that is stale after a restart.
2. **When the opening view is decided.** (a) **Before the map is mounted, once** — *picked*. The title stands, the map's area
   is bare for at most two seconds. (b) Open on the world and fly to the diver when the position comes: the first look is then
   a moving one, and it can move under a finger.
3. **Where centres are held back.** (a) **In `useMarkLayout`, beside the thinning, by zoom step** — *picked*. Both platforms'
   maps already pass through it, and it knows the camera. (b) In `MapScreen`, by leaving centres out of the marks: the screen
   would have to repaint at every settled gesture to learn the zoom.
4. **The sheet.** (a) **One `PlaceSheet` with the header, the lines and the way to the page; the diver's own site adds its
   dives under it** — *picked*. (b) A second component for catalogue marks: the same header, *Close* and pill twice (§4.1).

## What is on

`OPENS_SHOWING` becomes every kind. The diver's choice is a row in `settings` (`map_layers`, a JSON list of kinds), read by
`useMapLayers()` and written when a row of the sheet is pressed on the Map tab. An absent or unreadable row is every kind; a
word this build does not know is dropped; an empty list is a choice and is kept. Like the folded rail, it stays on the device
and a sign-out keeps it.

A focused map (*Show on map*) starts from the same choice plus the kinds its place needs (`FOCUS_SHOWS`), and what is
switched there is not stored: it was about one place.

**Centres wait.** While sites are on too, a centre is drawn from zoom step 14 (`CENTRES_FROM_STEP`, `domain/mapDrawn.ts`): a
phone's map is then about 300 km across in Europe and 470 km at the equator. A step rather than kilometres, because that is
what thinning counts in, so a wide window has the same density as a phone. A chosen centre is always drawn. Centres take no
room from sites (#113), so holding them back changes no other mark. The layers sheet says *4276 centres · when you zoom in*
while the rule applies.

## Where it opens

Decided once per mount, when the dives, the sites and the stored layers have been read. In order:

1. a focus, as today, always with room for its sheet, since every mark opens one now;
2. the diver's own places, framed as today (`regionFor`), whichever layers are on, opened out as far as the ten nearest marks
   when none of those drawn is there;
3. around the diver, if the position is known within two seconds;
4. the opening view.

**Around the diver** (`aroundRegion`, `domain/mapOpening.ts`): centred on them, reaching the tenth nearest site, at least
25 km each way. With fewer than ten sites on the device (a first download), 100 km each way. No upper limit: from Denver the
tenth site is 1,640 km away, and the view is a continent.

**The opening view**: Europe, Africa and the Red Sea on a map taller than it is wide, the whole world on a wider one.

**The position is read, never asked for.** A new `grantedPosition()` in `platform/location.ts` answers only when
`locationPermission()` already says `granted`: the last known position up to ten minutes old, else a rough fix, and null after
two seconds. It never calls `requestLocationPermission`, and a test holds it to that. In a browser that cannot say whether
access is granted, the answer is the opening view.

The map is drawn when there is a mark, or while a first download is under way with sites or centres switched on. Otherwise the
sentences stand as today: everything off, or only *Your dives* on with nothing to show.

## The first download

`cloud/catalogueDownload.ts` remembers outside React whether the last cycle failed; the engine says so through a dependency,
so a test's engine stays silent. A finished cycle clears it, and so does a page that lands. Whether a cycle runs this very
second is not kept: until the first download is over, one is running or about to. `useCatalogueDownload()` joins that with the
stored watermarks and answers one of:

| | |
|---|---|
| `done` | a guest's or an account's download has finished once, or the build has no backend |
| `running` | none has finished, and the last cycle did not fail |
| `failed` | none has finished, and the last cycle failed |

While it is `running`, the line under the title says *Downloading dive sites and centres…*, and once some have landed
*1500 sites · 1500 centres · downloading…*. While it is `failed`, the map's notice says so. The notice stays up while the
engine's own retry runs, so the map does not jump every time, and goes when a page lands or a cycle succeeds.

The camera is already settled when the marks arrive, and nothing moves it.

## The sheet

`pressMark` selects any mark. `PlaceSheet` draws: the name and *Close*; the figures of the diver's dives there, when there are
any; one line about the place; the first three lines of its description, when it has one and there are no dives to list; and
*Site page ›* or *Centre page ›*.

**The line about a site is the same on every sheet** (`formatSiteGlance`): its state or mark word (*unconfirmed*, *diving
prohibited*), the country by name, the depth range, the types, the ways in. The diver's own sheet reads `formatSiteFacts`
today, which says *EG* and the salinity; the directories keep that one, since a list needs the short form. **This goes a step
past the board**, which only turned *EG* into *Egypt* there: two lines about one site on one map would be two answers.
A centre's line is the country by name and the address.

**A mark under its sheet is brought out.** When the sheet has been laid out, the screen hands the map the area it covers
(`DiveMapHandle.reveal`), and the map moves up just enough for the mark and its halo to stand clear. A mark already clear
moves nothing. `riseFor`, a pure function in `domain/mapFocus.ts`, works out how far, and both platforms' maps hand it the
mark's point in their own pixels. Once for each sheet, as it opens.

In a wide window the sheet is the card in the corner, as the diver's own is now (#143).

## The line under the title and the layers sheet

- The dives leave the line when there are none and another kind is on.
- Sites count every site with a position, the dived ones included, as the layers sheet already counts them.
- *Your dives* wears Ponor's mark (`mark-mono.png`) in the solid pill. `MAP_KIND_MINE_FIGURE` goes.

## Checks

- Unit tests for each pure function: `aroundRegion`, the opening order, the centres' step, `riseFor`, `formatSiteGlance`, the
  stored layers, the download's three answers. Screen tests for each row of the issue's *Done when*.
- **On the iPhone simulator**, dark and light, English and Czech: no dives without and with the location allowed (Prague,
  Hurghada), with dives, a first download from an erased app, one with the network off, every kind of sheet, a mark low on the
  map.
- **In a browser** on an export: the same first visit, watched for a frozen tab while the marks land page by page.
- How long the Map tab takes to open with about 8,000 places on, before and after. #113 measured switching them on; opening
  with them is new.

## Records

DESIGN.md §0.6 (M3f reversed), §3 (what is on, where it opens, the centres' step, the sheet), §7 (the download's state), §10
(the picks and what was turned down). No server change, no migration, no native change.

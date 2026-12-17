# #161 · The picker: places before you type, a look before you pick

Issue #161. The board *#161 · The picker* on the design canvas's *Work in progress* page was approved by the owner on 16 Dec 2026. Its frames are the app's own screens, rendered from a throwaway build. The decisions are recorded in the issue body under *Settled on the design canvas*. This document turns them into what gets built.

## Why

The owner, using the app on an iPhone (12 Dec), made three complaints. The picker shows nothing to choose until you type, unless you happen to have dives. A tap on a row picks a place on the spot, so two places with similar names cannot be told apart. And once places near you are listed as the page opens, the *Near me* pill is close to redundant (13 Dec). The map pill went the same way (16 Dec): the map is for finding a place by where it is, and it should have the screen to itself.

## Goals

- A diver opening *Choose a site* or *Choose a centre* sees places to choose from without typing.
- The page still never asks for the location by itself (§0.6: *Near me asks the device only when pressed, and keeps nothing*).
- Every place can be looked at before it is picked: its description, its page, where it is on the map.
- Neither pill remains. The map is a page of its own, opened from the list.

## Non-goals

- No locate button on any map. That is #159, and it will land on the new map page.
- No change to how the catalogue is searched when typing (`browseCatalogue`, tiers, regions, #93).
- No change to the create pages, beyond how many screens they close.
- No change to other lists. #5's *a list picks on every row* still holds everywhere except this page.

## Anti-goals (a failure even if it works)

- The page raising the location sheet without the diver pressing something.
- A dead control. A press that silently does nothing, for example a denied permission's row on iOS, where the system sheet never shows again.
- A list that keeps shifting under the diver's thumb while it settles. One step is accepted (section 1, *Looking*): a mis-tap now opens a card, it does not pick.
- A pick reaching the form twice, or a pick that closes the dive form itself.

## Approaches considered (on the canvas)

- **What leads with nothing typed:** A *Near you*, then *Dived here* (**picked**); B *Dived here*, then *Near you*. A puts the places you just dived, or are about to dive, above the keyboard. B buries them under it on a trip's first day.
- **The look before picking:** A an ⓘ beside every row; B a long press; C a tap opens a card (**picked**). C costs a second tap on every pick and bends #5 on this page. In return, the look is the default path and not a hidden one.
- **The keyboard as the page opens:** A up, as today (**picked**); B down until the search is tapped.
- **The *Near me* pill:** A kept only as the ask; B replaced by a row in the list (**picked**); C kept as a filter.
- **The *Map* pill:** replaced by the list's first row, with the map as a page of its own (the owner's idea, drawn and approved).

## The design

### 1. The list with nothing typed

The order, top to bottom, under the search field (no pills):

1. **Choose on the map**: one 48 pt row, the name in ink (`pickerRowName`), the map glyph trailing, muted. It shows only while nothing is typed.
2. **The near slot**, one of:
   - **Near you · within 50 km** (`picker.nearYou`): when access is granted and a fix is known. It holds the nearest **five** places with a usable position within 50 km, nearest first. The order is `shownBin`, then confirmed before unconfirmed, then distance, exactly as Near me orders it today. Under them, when there are more, comes **Show all N** (`Zobrazit všech N`, only from six on; N counts every place within 50 km, dived or not). It is a 48 pt row in the muted meta voice, and it opens the rest in place for as long as the page stays open. A dived place shown here carries the line `dived · 4 dives`. **A place stands once on screen** (my call, after the builder check): *Dived here* leaves out only the places *Near you* is showing, the five, or all of them once *Show all* is open. So a dived place 30 km away, behind five closer community places, stays in *Dived here* until *Show all* brings it up.
   - **Looking** (my call): when access is granted but the fix has not landed. The group's heading stands with the existing muted line *Looking for places within 50 km…* (`picker.lookingNear`) under it. When the fix lands, the line becomes the rows in one step, and *Dived here* moves down once. That step is accepted. `grantedPosition` answers from the last known fix at once in most cases, waits 2 s at most, and a mis-tap meanwhile opens a card rather than picking. When nothing is in range on the phone, the line also shows while the server is still being asked about the fix (`useNearbySupplement`), as today.
   - **Granted, but no fix within the timeout:** the row that asks stands **in the slot** (not at the end, so nothing below moves), with *couldn't find where you are · try again*.
   - **The row that asks** (*Places near you*): when access is not granted. See section 2.
   - **Nothing within 50 km.** (`picker.nothingNear`): granted, a fix, the catalogue and the server have answered, and nothing is in range. The heading stays, as Near me's sentence does today.
3. **Dived here** (a centre's: *Dived with*), as today, minus anything already listed under *Near you*.
4. **The row that asks, refused**, when it has moved to the end (section 2).

**The centre picker.** When the dive's site has a usable position, the centre picker keeps today's list: *Dived with*, then *Near [site]* within 10 km. It shows no near slot and no row that asks, because your own position adds nothing there. When the dive has no site, or its site has no position, it does exactly what the site picker does. *Choose on the map* shows in both cases.

**A new diver** with no dives and no access sees *Choose on the map*, the row that asks, and *Type a name to find a site or create one.* (`picker.promptSite` / `promptCenter`), which keeps its place above the rows. With access, they see *Choose on the map* and *Near you*, and no prompt.

**Typing** removes the map row, the near slot and the row that asks, and lists exactly what it lists today: *Dived here* and *Other sites*, counted, then *Create "…"*. The fix plays no part in a typed list any more. Today *Near me* on plus a query gave a near-only list; that mode is gone.

### 2. Location: read when granted, asked only on a press

- **As the page opens**, it reads the standing permission with `locationPermission()`, which never raises a sheet. When the permission is `granted`, the page takes `grantedPosition()` (#158; last known, else a balanced fix, 2 s timeout). The page is the site picker, or the centre picker without a positioned site. The fix is kept for the page's lifetime only, as Near me's is. It feeds the list, the server's near search (`useNearbySupplement`) and the map's opening.
- **The row that asks**: *Places near you*, with a muted line and the `location` glyph trailing (Android `near_me`). It is the Create row's grammar: a 64 pt row with name, meta and a muted glyph. Its states:

| Standing / outcome | Where it stands | Its line | A press |
|---|---|---|---|
| `undetermined`, `unknown` | the near slot | *asks where you are · nothing is kept* | `roughPosition()`, which may raise the sheet: the diver's own act |
| asking | the near slot | the same, with #153's turning ring in place of the glyph | ignored while the phone answers (as Near me's second press is today) |
| yes | becomes *Near you* | | |
| `denied` (at open, or as the answer) | **the end of the list** | *location is off for Ponor · turn it on in Settings* | opens the phone's Settings (`Linking.openSettings`, as the Location row in Preferences does) |
| `servicesOff` (at open, or as the answer) | the end | *Location Services are off for this device* | opens the phone's Settings, as the board drew it; on iOS that is Ponor's own page, the nearest one an app can open |
| `timedOut`, `failed`, `imprecise` (as the answer to a press) | the end | *couldn't find where you are · try again* | asks again |
| granted, no fix within the timeout | the slot | *couldn't find where you are · try again* | asks again |

A refusal known when the page opens (`denied`, `servicesOff`) puts the row at the end from the first frame, so nothing moves. A row moves only as the answer to the diver's own press.

- **Back from Settings.** When the app comes back to the foreground (`useForegroundReturn`, as the Map tab and Preferences do), the page reads the permission again. If it is now granted, the page takes a fix, and the row becomes *Near you*.
- **The browser.** There is no per-app settings page to open, and `openSettings` rejects there. A denied row on the web says so in words, as Preferences' `locationUnreachable` does, and its press asks again. It is never a dead control. The builder confirms what `roughPosition` and `locationPermission` answer in a browser and words that one case.
- Nothing about the position is stored. The rule in §0.6 still holds: only a press can raise the system sheet. That is the row's press, or *Choose on the map* when its opening rule finds nothing to frame and asks, as the *Map* pill's press does today (#30, the owner's call).

### 3. A tap on a place opens its card

- **Every place row** opens the card: under *Near you*, *Dived here*, *Other sites*, *Near [site]*, the selected place's row included. *Create "…"*, *Choose on the map*, the row that asks and *Show all N* keep their own actions.
- **Opening the card** puts the keyboard away (`Keyboard.dismiss()`) and dims the list under a scrim, the black scrim the board draws. A tap on the scrim closes the card. The card stands on the bottom edge.
- **The card is `MapPickCard`**, extended with three optional props:
  - `description`: the place's catalogue `description` (a site's or a centre's), in `siteDescription`'s face with the card's own inset, at most **four lines** (`numberOfLines={4}`). It is left out when the place has none.
  - `onPage`: **See its page ›**, the row that opens a page (`allRow` + `RowMark kind="page"`, #5), inset to the card's column.
  - `onMap`: **Show on map ›**, the same row, given only by the list's card.
  - Then *Use this site* / *Use this centre* (`ActionButton` primary), and *Close* in the head as today.
- **Use this site** completes the pick and closes the picker (section 5's counts).
- **Android's back button** closes an open card before it leaves the page (`BackHandler`). On iOS the edge swipe leaves the page as it does today (my call: no gesture of our own over the native one).
- **VoiceOver**: a place row remains a button named by its name. Whether it needs a hint (*opens its card*) is the builder's call, with a new string in both languages if so.

### 4. The map as a page of its own

- **Routes:** `/pick/site/map` and `/pick/center/map`, pushed from the list with the same `token`, plus `chosen=<id>` when *Show on map ›* pushed it. They are thin route files, as `pick/site.tsx` is. The page is the placing page's grammar (`PlacePositionScreen`): `‹ Back` (`back.any`, `pickerBack`), the heading *Choose on the map* (`pickerHeading`), and the map to the bottom of the display. There is no search and no pills. `‹ Back` and the swipe return to the list, which keeps its query, its expanded *Show all* and its fix.
- **What it draws:** every place with a position (`pickerMapPlaces` with an empty query), as #84's marks. A card's line reads as the place's list row with nothing typed (*dived* / *other*). The fix only frames the camera.
- **Where it opens** (`pickerMapOpening`, reordered; my call after the builder check):
  1. with `chosen`, that place, with its card open and the camera clearing the card (`CARD_REACH` / `CLEARANCE`);
  2. the place the field holds;
  3. for a centre, the dive's site;
  4. the position, when access is granted;
  5. the places dived;
  6. the ask (`useMapOpening`).

  Today the fix came first, but it existed only after a *Near me* press. Read without asking, it would win almost every time: editing an old dive from home would open on home, not on the dive's site. The board's line put the position first; this order keeps it first for a new dive, which has no place held. The fix is not handed over a route. The map page reads the permission and takes `grantedPosition()` itself, and only when the earlier steps found nothing. It shows the map's ground while waiting (2 s at most), as the asking state does today.
- **Unchanged:** a tap on a mark chooses it, a tap on the water drops the pin and *Create a site here*, and the hint pill. The mark's card is `MapPickCard` with `description` and `onPage`, and no `onMap`.
- **What goes:** a typed search no longer narrows the marks or moves the camera (`PickerMap`'s `query` prop and `regionFor(found)`). §10 records why: a name is found in the list, a place by where it is, and *Show on map ›* joins them.

### 5. Pages from the card, and how many screens a pick closes

- **See its page ›** pushes `/site/[id]` or `/center/[id]` with `pick=<token>`. The site page has *Use this site* in its footer today, and that stays. **The centre page gets the same footer**, *Use this centre*, with the same `picking` / `once` guard and `‹ Back` claimed while picking.
- **The count of screens to close** is no longer fixed per page. Each page pushed for a pick carries a **`depth`** param: the number of screens between it and the form, itself included. A page passes `depth + 1` to what it pushes, and completes with `completePlacePick(token, pick, depth)`. Today's fixed numbers become defaults when the param is missing:

| Page | depth |
|---|---|
| picker (list) | 1 |
| map page | 2 |
| create page from the list | 2 |
| create page from the map's pin | 3 |
| site / centre page from the list's card | 2 |
| site / centre page from the map's card | 3 |
| site page from a near-match on a create page | create's + 1 (3 or 4) |

`completePlacePick`'s `screensToClose` widens from `1 | 2 | 3` to a positive integer, checked to be at least 1. The registry's idempotence stays as it is.

### 6. Words

New strings, in en and cs, in the picker's group (the spike's `spike161` group goes):

| Key (suggested) | en | cs |
|---|---|---|
| `picker.mapRow` / map page title | Choose on the map | Vybrat z mapy |
| `picker.nearAskName` | Places near you | Místa ve vašem okolí |
| `picker.nearAsk` | asks where you are · nothing is kept | zeptá se na polohu · nic se neukládá |
| `picker.nearDenied` | location is off for Ponor · turn it on in Settings | poloha je pro Ponor vypnutá · zapněte ji v Nastavení |
| `picker.nearServicesOff` | Location Services are off for this device | služby určování polohy jsou v zařízení vypnuté |
| `picker.nearFailed` | couldn't find where you are · try again | polohu se nepodařilo zjistit · zkuste znovu |
| `picker.showAll` | Show all {{count}} | Zobrazit všech {{count}} |
| `picker.seeItsPage` | See its page | Zobrazit stránku |
| `picker.showOnMap` | Show on map | Zobrazit na mapě |

Also the web's denied sentence from section 2, if it needs one. `picker.nearMe`, `picker.map` and the list-sentence refusals that only Near me used (`picker.locationDenied`, `locationServicesOff`, `locationFailed`) go if nothing else reads them.

### 7. DESIGN.md and the canvas

- **§0.6, the picker section:**
  - the pill row goes;
  - the list with nothing typed, the row that asks and its states, and *Choose on the map*;
  - *The rows carry no mark (#5: a list picks on every row)* becomes "a tap opens the card";
  - the map paragraph becomes the map page;
  - the card's description, *See its page ›* and *Show on map ›*;
  - the centre page's footer.
- **§10:** a dated entry for each:
  - the card replacing the pick on the spot on this page, and why: similar names;
  - the map as a page with no search, and why;
  - both pills removed, the near slot read from a granted permission (#158's rule), and the ask moved into the list;
  - the `depth` param replacing the fixed counts.
- **The canvas, after the merge:** board b161 moves to page B after strip 05, and strip 05 is redrawn as built in the same move (CLAUDE.md). The kit is `.superpowers/kept/issue-161/canvas`.

## Constraints

- Every style comes from `theme/styles.ts` tokens; no colour literals. The scrim needs a token if none exists: the builder looks for an existing modal scrim first.
- `domain/placePicker.ts` stays the one owner of what the list holds. The near slot's grouping, the cap and the dedupe live there and are tested there. The screen renders.
- `SitePicker` and `CentrePicker` keep reading only their own tables (#36).
- Parallel sessions collide on DESIGN.md §10, `theme/styles.ts` and the i18n files: rebase on `main` before the PR.

## Left to the builder

- Splitting `PlacePickerScreen.tsx` (758 lines today): the list, the card overlay, the row that asks and the map page are natural parts.
- Whether `pickerGroups` keeps the `near` input under a new meaning or takes a new one. The old near-only mode is deleted either way.
- The exact Android behaviour of the scrim and the card (`BackHandler`), and whether the row that asks needs an accessibility hint.
- How the web words the denied row (section 2).

## Done when

- The issue's *Done when* holds: places without typing, the page never asks unprompted, a place's page before picking it, checked on the simulator, dark and light, with and without dives and location access.
- Also: a pick from the card, from a page opened from the card, from the map page and from a page opened from the map's card each reaches the form once and closes exactly the pushed screens.
- `npx tsc --noEmit`, lint and the Jest suite pass as CI runs them.

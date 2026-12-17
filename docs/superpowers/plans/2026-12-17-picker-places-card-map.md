# The picker: places before typing, a look before picking — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** *Choose a site* / *Choose a centre* lists places as it opens. It reads a granted position without asking, or offers a row that asks. A tap on a place opens a card with *See its page ›*, *Show on map ›* and *Use this site*. The map becomes a page of its own, and both pills go.

**Architecture:** `domain/placePicker.ts` stays the one owner of what the list holds (the near slot, the cap, the dedupe). A new hook owns the location states (read, ask, refusal, return from Settings). The list page renders the items and the card overlay. A new map page (`/pick/site/map`, `/pick/center/map`) renders `PickerMap` full height. A `depth` route param replaces the fixed counts of screens a pick closes.

**Tech Stack:** Expo + TypeScript, expo-router, React Native, Jest + @testing-library/react-native, i18next (en + cs).

**Spec:** `docs/superpowers/specs/2026-12-17-picker-places-card-map-design.md` (read it first; this plan argues from it). Issue #161's body, *Settled on the design canvas*, is the owner's record.

## Global Constraints

- Styles come only from `src/theme/styles.ts` (tokens through `theme`); no colour or size literals in components. New styles get a named entry there.
- Every new word exists in `src/i18n/en.ts` and `src/i18n/cs.ts` (the parity test in `src/i18n/index.test.ts` enforces it), with the exact words of the spec's section 6.
- The page never raises the system location sheet except on a press: the row that asks, or *Choose on the map* when its opening rule answers `'ask'`.
- `SitePicker` reads only the sites table, `CentrePicker` only the centres table plus the dive's one site (#36).
- `completePlacePick` stays the only way a pick reaches the form, and its idempotence is untouched.
- CI's checks, all of which must pass: `npm run typecheck` (in a fresh worktree run `npx expo customize tsconfig.json` first), `npm run lint`, `npm test -- --ci`.
- Repo text is English. Issues, PRs and commits are public: no artifact links and no personal data.
- Parallel sessions touch DESIGN.md §10, `theme/styles.ts` and the i18n files: rebase on `origin/main` before the PR.

## Review Focus

1. **A double tap on a push** (*Choose on the map*, *See its page ›*, *Show on map ›*) must push one page, not two. Test in Task 8 and Task 7 (`once`).
2. **A place with no usable position**: it is never under *Near you*, and its card has no *Show on map ›*. A press there would open a map on nothing. Tests in Tasks 1 and 8.
3. **Coming back from Settings with access now granted**: the row turns into *Near you* without reopening the page. Test in Task 6.
4. **A `depth` param that is missing, `'0'`, `'-1'`, `'abc'` or an array**: falls back to the page's old fixed count. It must never dismiss the form itself. Test in Task 3.
5. **The browser**: a denied row is never a dead control. It says the web sentence and asks again. Test in Task 7.

---

### Task 1: The list's rules: the near slot, the cap, one place once

**Files:**
- Modify: `src/domain/placePicker.ts`, `src/screens/PlacePositionScreen.tsx` (its `pickerMapPlaces` call passes `showAllNear: false`)
- Test: `src/domain/placePicker.test.ts`

**Interfaces:**
- Consumes: nothing new.
- Produces:
  - `export const NEAR_YOU_SHOWN = 5;`
  - `PickerInput.near: MapPoint | null`: new meaning. It is the diver's position, read or asked, and is used **only with nothing typed**. The doc comment says so; the old *Near me* near-only mode is deleted.
  - `PickerInput.showAllNear: boolean` (new, required; `false` shows the nearest `NEAR_YOU_SHOWN`).
  - `PickerGroup.allCount?: number`: on the `'near'` group only, when it is capped and holds more. It is the number of places within `NEAR_ME_RADIUS_KM`.
  - `PickerRow.description: string | null`, the place's catalogue description, trimmed, with blank → null. `PickerRow.point: MapPoint | null` comes from `pointOf(place)`.
  - `PickerPlace` gains `description?: string | null`.
  - `pickerMapPlaces` ignores `near`. `PickerMapGroup = 'dived' | 'other'`.

- [ ] **Step 1: Write the failing tests** in `placePicker.test.ts`. Replace the old *Near me* tests (those passing `near` and expecting a near-only list, and `pickerMapPlaces`' *measures from the Near me fix at any distance*) with these:
  - `with nothing typed and a position, Near you leads with the nearest five, nearest first, then Dived here`: 7 places within 50 km plus 1 dived place 200 km away. Expect groups `['near', 'dived']`, `near.rows.length === 5`, `near.allCount === 7`, the distances ascending, and `dived` holding the far place.
  - `showAllNear lists every place within 50 km and drops allCount`: `near.rows.length === 7`, `allCount === undefined`.
  - `a dived place among the five shown stands only under Near you`: its id is in `near`, not in `dived`, and its row's `dived.dives` is set.
  - `a dived place within 50 km but beyond the five stays in Dived here until showAllNear`: with `false` it is in `dived` only; with `true` it is in `near` only.
  - `five or fewer within range carry no allCount`.
  - `a place with no usable position is never under Near you`.
  - `typed, the position plays no part`: with `query: 'vis'` and `near` set, the groups are `['dived', 'other']` as without `near`.
  - `the centre picker with a positioned dive site keeps Dived with and Near [site], whatever the position`: `kind: 'center'`, `nearSite` set and `near` set → groups `['dived', 'nearSite']`.
  - `the centre picker with no positioned site leads with Near you as the site picker does`.
  - `rows carry the description and the point`: a description of `'  '` reads `null`, `'Ridge'` reads `'Ridge'`, and `point` equals the place's coordinates (null without them).
  - `pickerMapPlaces ignores the position: dived places are dived, the rest other`.

- [ ] **Step 2: Run them to verify they fail**
  Run: `npx jest src/domain/placePicker.test.ts`
  Expected: FAIL (no `showAllNear`, `allCount`, `description` or `point`; the old near-only behaviour).

- [ ] **Step 3: Implement it in `pickerGroups`**
  - Typed: as today, ignoring `near`.
  - Untyped, with `near` set and not (`kind === 'center' && nearSite !== null`): all readable matching places with a point within `NEAR_ME_RADIUS_KM`, ordered as the old near list (`shownBin`, then `ranksLower`, then km). Then the cap, then `dived` minus the ids shown.
  - Otherwise: today's `dived` and `nearSite`.
  - `rowOf` fills `description` and `point`.

- [ ] **Step 4: Run them to verify they pass**
  Run: `npx jest src/domain/placePicker.test.ts`
  Expected: PASS, together with `npx jest src/screens/PlacePositionScreen.test.tsx`. Then `npx tsc --noEmit` lists only `PlacePickerScreen.tsx`'s calls; Tasks 7–9 fix those.

- [ ] **Step 5: Commit** `Picker rules: Near you leads with the nearest five, one place once (#161)`

### Task 2: Where the map opens, held place first

**Files:**
- Modify: `src/domain/pickerMap.ts`, `src/screens/PlacePositionScreen.tsx` (its `pickerMapOpening` call passes `chosen: null`; it keeps its own order otherwise)
- Test: `src/domain/pickerMap.test.ts`

**Interfaces:**
- Produces:
  - `OpeningInput.chosen: MapPoint | null` (new, first).
  - `pickerMapOpening` order: `chosen` (zoomed towards), `selected`, `anchor`, `fix`, `dived` (framed), else `'ask'`.
  - `export function needsPosition(input: Omit<OpeningInput, 'fix'>): boolean`: true when `chosen`, `selected` and `anchor` are all null.

- [ ] **Step 1: Write the failing tests:**
  - `opens on the chosen place before anything else`;
  - `opens on the held place before the position`: `selected` and `fix` both set, and the region is centred on `selected`;
  - `opens on the dive's site before the position`;
  - `opens on the position before the places dived`;
  - `asks when there is nothing at all`;
  - `needsPosition is true only with no chosen, held or anchor place`.
- [ ] **Step 2: Run them to verify they fail:** `npx jest src/domain/pickerMap.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement it.** Reorder, add `chosen` and `needsPosition`. Update the doc comment: the position now comes from a granted read and is no longer a *Near me* press (spec section 4).
- [ ] **Step 4: Run them to verify they pass:** `npx jest src/domain/pickerMap.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `The picker's map opens on the held place before the position (#161)`

### Task 3: How many screens a pick closes: `depth`

**Files:**
- Modify: `src/navigation/placePick.ts`
- Test: `src/navigation/placePick.test.ts`

**Interfaces:**
- Produces:
  - `completePlacePick(token: string, pick: PlacePick, screensToClose: number): void`. A value that is not an integer ≥ 1 closes 1.
  - `export function depthParam(param: string | string[] | undefined, fallback: number): number` reads the first value through `firstParam`. It answers an integer ≥ 1, else `fallback`.

- [ ] **Step 1: Write the failing tests:**
  - `depthParam reads '3' as 3 and ['2','5'] as 2`;
  - `depthParam falls back for undefined, '', '0', '-1', '1.5' and 'abc'`;
  - `complete closes four screens when asked to` (`router.dismiss` called with 4);
  - `complete given 0 or NaN closes one screen`.
- [ ] **Step 2: Run them to verify they fail:** `npx jest src/navigation/placePick.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement both.** Widen the type, guard the count, add `depthParam`. Update the module comment's list of who completes (the map page, the centre page).
- [ ] **Step 4: Run them to verify they pass.** Expected: PASS.
- [ ] **Step 5: Commit** `A pick closes as many screens as its page says (#161)`

### Task 4: The card's new rows, and every new word

**Files:**
- Modify: `src/components/MapPickCard.tsx`, `src/theme/styles.ts`, `src/i18n/en.ts`, `src/i18n/cs.ts`
- Test: `src/components/MapPickCard.test.tsx`

**Interfaces:**
- Produces:
  - `MapPickCard` gains optional props `description?: string | null`, `onPage?: () => void` and `onMap?: () => void`. The labels come from `t('picker.seeItsPage')` and `t('picker.showOnMap')`.
  - The order: head (name, line, *Close*), the description (`numberOfLines={4}`), *See its page ›*, *Show on map ›*, the primary action.
  - Styles: `mapPickCardDescription` (`siteDescription`'s face with no horizontal inset of its own) and `mapPickCardLink` (`allRow` with `paddingHorizontal: 0`, on the hairline; the second link sits directly under the first, with no extra gap).
  - Keys in the `picker` group, words verbatim from spec section 6:
    - `mapRow`, `nearAskName`, `nearAsk`, `nearDenied`, `nearServicesOff`, `nearFailed`, `showAll` (`'Show all {{count}}'` / `'Zobrazit všech {{count}}'`, plain, no plural forms: N ≥ 6 always), `seeItsPage` and `showOnMap`;
    - also `nearDeniedWeb`: en `'location is blocked for this page · allow it in the browser'`, cs `'poloha je pro tuto stránku zablokovaná · povolte ji v prohlížeči'`.

- [ ] **Step 1: Write the failing tests:**
  - `shows the description in at most four lines` (the Text has `numberOfLines` 4 and the given words);
  - `draws no description when there is none or it is null`;
  - `See its page and Show on map each call their own handler` (press both by text, each mock called once);
  - `draws neither link without its handler` (today's map pin card is unchanged).
- [ ] **Step 2: Run them to verify they fail:** `npx jest src/components/MapPickCard.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement the props, the two styles and the strings.** Each link is a `Pressable` with `pressedStyle(styles, 'row', styles.mapPickCardLink)`, `allRowLabel` and `<RowMark kind="page" />`.
- [ ] **Step 4: Run** `npx jest src/components/MapPickCard.test.tsx src/i18n`. Expected: PASS.
- [ ] **Step 5: Commit** `The pick card can show a description, its page and the map (#161)`

### Task 5: Pages a pick can come from: the centre page's footer, and `depth` everywhere

**Files:**
- Modify: `src/screens/DiveCenterScreen.tsx`, `src/screens/DiveSiteScreen.tsx`, `src/screens/NewPlaceScreen.tsx`
- Test: `src/screens/DiveCenterScreen.test.tsx`, `src/screens/DiveSiteScreen.test.tsx`, `src/screens/NewPlaceScreen.test.tsx`

**Interfaces:**
- Consumes: `depthParam`, `completePlacePick(…, number)` (Task 3).
- Produces: `/center/[id]` and `/site/[id]` accept `pick=<token>` and `depth=<n>`. `/site/new` and `/center/new` accept `depth` (default 2). They pass `depth + 1` to a near-match's page.

- [ ] **Step 1: Write the failing tests:**
  - DiveCenterScreen: `opened with a pick token it offers Use this centre, which completes the pick with the place and closes depth screens`. Params `{ id, pick: 'tok', depth: '3' }` → `completePlacePick('tok', { id, name }, 3)`.
  - DiveCenterScreen: `without depth a centre page closes two screens`.
  - DiveCenterScreen: `without a live request it shows no footer` (mirror the site page's test).
  - DiveSiteScreen: `a site page from a pick closes its depth`. Params `depth: '2'` → 2; no `depth` → 3, today's near-match count.
  - NewPlaceScreen: `a create page opened from the map closes three screens` (params `depth: '3'`).
  - NewPlaceScreen: `its near-match opens the site page one deeper` (`router.push` params include `depth: '4'` when its own depth is 3, and `'3'` with none).
- [ ] **Step 2: Run them to verify they fail:** `npx jest src/screens/DiveCenterScreen.test.tsx src/screens/DiveSiteScreen.test.tsx src/screens/NewPlaceScreen.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement it.** In DiveCenterScreen, copy DiveSiteScreen's `pickToken`, `picking`, `once` and `back` pattern, and the footer (`formFooter` + `ActionButton` primary with `t('picker.useThisCenter')`, `liftedBottomInset`, the scroll's bottom padding 24 while picking). In all three screens, replace the fixed count with `depthParam(params.depth, <old count>)`.
- [ ] **Step 4: Run them to verify they pass.** Expected: PASS.
- [ ] **Step 5: Commit** `A centre's page can be picked from, and pages close by depth (#161)`

### Task 6: The picker's location, read when granted, asked on a press

**Files:**
- Create: `src/hooks/usePickerLocation.ts`
- Test: `src/hooks/usePickerLocation.test.tsx`

**Interfaces:**
- Consumes: `locationPermission()`, `grantedPosition()`, `roughPosition()`, `useForegroundReturn`, and `expo-linking`'s `openSettings`.
- Produces:
```ts
export type NearRefusal = 'denied' | 'servicesOff' | 'failed';
export type PickerLocation =
  | { state: 'reading' }                 // the permission read is out
  | { state: 'locating' }                // granted, the fix is coming (the Looking line)
  | { state: 'on'; fix: MapPoint }
  | { state: 'ask' }                     // undetermined or unknown: the row that asks, in the slot
  | { state: 'asking' }                  // pressed, the phone answers (the turning ring)
  | { state: 'refused'; reason: NearRefusal; at: 'slot' | 'end' };
export function usePickerLocation(active: boolean): { location: PickerLocation; ask: () => void; openSettings: () => void };
```
  The transitions are the spec's section 2 table:
  - `granted` → `locating` → `on`, or `refused{failed, slot}` when `grantedPosition` is null;
  - `denied` / `servicesOff` at open → `refused{…, end}`;
  - `undetermined` / `unknown` → `ask`;
  - `ask()` from `ask` or `refused` → `asking` → `roughPosition`: found → `on`; `denied` → `refused{denied, end}`; `servicesOff` → `refused{servicesOff, end}`; else `refused{failed, end}`. It is ignored while `asking` or `locating`.
  - A foreground return in `ask` or `refused` re-reads the permission and, when it is `granted`, goes `locating` → `on`.
  - `openSettings()` calls `Linking.openSettings()`, and on rejection falls back to `ask()`, so it is never a dead control.
  - `active === false` (the centre picker with a positioned site) reads nothing and stays `reading`.
  - Answers that land after unmount are dropped.

- [ ] **Step 1: Write the failing tests** (`renderHook`; mock `../platform/location`, `../platform/locationPermission`, `expo-linking` and `../hooks/useForegroundReturn`, capturing its callback):
  - `granted: reads the position without asking`: `roughPosition` is never called, and the states run `reading` → `locating` → `on`.
  - `granted but no fix: the try-again row in the slot` → `{ refused, failed, at: 'slot' }`.
  - `undetermined and unknown: the row that asks, and nothing asked`.
  - `denied or Location Services off at open: the row at the end` (two cases).
  - `ask: rough position found turns it on`.
  - `ask: each refusal moves the row to the end`: `denied`, `servicesOff`, `timedOut` → failed, `imprecise` → failed.
  - `a second ask while asking asks once`.
  - `coming back with access granted turns the row into Near you`.
  - `openSettings opens Settings, and asks instead when that fails`.
  - `inactive, it reads nothing`.
  - `an answer after unmount changes nothing`.
- [ ] **Step 2: Run them to verify they fail:** `npx jest src/hooks/usePickerLocation.test.tsx`. Expected: FAIL (no module).
- [ ] **Step 3: Implement the hook** in `src/hooks/usePickerLocation.ts`. The doc comment carries §0.6's rule and the spec's table.
- [ ] **Step 4: Run them to verify they pass.** Expected: PASS.
- [ ] **Step 5: Commit** `The picker reads a granted position and asks only when pressed (#161)`

### Task 7: The list page: no pills, *Choose on the map*, the near slot

**Files:**
- Create: `src/components/picker/PickerNearRow.tsx`
- Modify: `src/screens/PlacePickerScreen.tsx`, `src/theme/styles.ts`
- Test: `src/screens/PlacePickerScreen.test.tsx` (the `Near me` and `the map (#30)` blocks, and the map blocks after them, go and are replaced as listed)

**Interfaces:**
- Consumes:
  - `pickerGroups` with `near` and `showAllNear`, and `NEAR_YOU_SHOWN` (Task 1);
  - `usePickerLocation(active)` (Task 6), where `active = !(kind === 'center' && nearSite !== null)`;
  - the strings (Task 4).
- Produces:
  - `PickerNearRow({ location, onAsk, onOpenSettings, styles, scheme })`. It renders the row in its `ask` / `asking` (`BusyRing`) / `refused` states with the spec's lines.
  - On the web (`Platform.OS === 'web'`) a `denied` row reads `nearDeniedWeb` and its press is `onAsk`; elsewhere `denied` and `servicesOff` press `onOpenSettings`, and `failed` presses `onAsk`.
  - The trailing glyph is `{ ios: 'location', android: 'near_me' }`, muted.
  - The list's first row: `{ type: 'mapRow' }`, 48 pt, `t('picker.mapRow')`, the glyph `{ ios: 'map', android: 'map' }` muted. It pushes `{ pathname: kind === 'site' ? '/pick/site/map' : '/pick/center/map', params: { token } }` inside `once`.
  - The order with nothing typed is spec section 1's:
    1. the map row;
    2. the slot: *Near you* rows and *Show all N*, or the title plus the Looking line (`picker.lookingNear`) while `locating` or while the server is asked with no local rows, or the title plus *Nothing within 50 km.*, or the row in `ask` / `asking` / `refused{at: 'slot'}`;
    3. the other groups;
    4. the row in `refused{at: 'end'}`.
  - Typed: no map row, no slot, today's groups and *Create*.
  - *Type a name…* stands when, with nothing typed, no group has a row and the reads have answered. The row that asks does not count as a row.
  - Styles: `pickerActionRowShort` (`pickerRow` at 48 min height, for the map row and *Show all*).

- [ ] **Step 1: Write the failing tests** (mock `usePickerLocation` at its module and set its state per test):
  - `has no pills: neither Near me nor Map`;
  - `opens with Choose on the map first, which pushes the map page with the token once` (press twice: one `router.push` with `{ pathname: '/pick/site/map', params: { token: 'tok' } }`);
  - `the centre picker's map row pushes /pick/center/map`;
  - `with a position, Near you leads with five and Show all N, then Dived here`;
  - `Show all lists every place within 50 km in place`;
  - `while locating, the Near you heading and Looking for places stand above Dived here`;
  - `nothing in range says Nothing within 50 km under the heading`;
  - `without access, the row that asks stands under the map row and asks on a press`;
  - `asking turns the ring in the row`;
  - `after a no the row stands at the end and a press opens Settings`;
  - `with Location Services off the row says so and opens Settings`;
  - `a failed fix says to try again and asks again`;
  - `on the web a denied row says so for the browser and asks again`;
  - `a new diver without access sees the map row, the row that asks and Type a name`;
  - `typing hides the map row and the slot and lists as today`;
  - `the centre picker with a positioned site keeps Dived with and Near [site] and asks nothing` (the hook called with `false`).
  - Keep and adapt: `the prompt`, `the live supplement` (near search fed by the hook's fix), `a double tap`, `in Czech`.
- [ ] **Step 2: Run them to verify they fail:** `npx jest src/screens/PlacePickerScreen.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement it.**
  - Remove the pill row, `NearMe`, `toggleNearMe`, `toggleMap`, `useMapOpening`, the inline `PickerMap`, the refusal sentence and the map notes.
  - Build the items as listed above.
  - A row's tap still picks in this task (Task 8 swaps it for the card).
  - The page comment's *Near me asks the device only when pressed* section is rewritten for the hook and the row.
- [ ] **Step 4: Run** `npx jest src/screens/PlacePickerScreen.test.tsx` and `npx tsc --noEmit`. Expected: PASS. Type errors remain only in `PickerMap` callers, which Task 9 fixes.
- [ ] **Step 5: Commit** `The picker opens on places: no pills, a map row and a row that asks (#161)`

### Task 8: A tap opens the card

**Files:**
- Create: `src/components/picker/PlaceCardOverlay.tsx`
- Modify: `src/screens/PlacePickerScreen.tsx`, `src/theme/styles.ts`
- Test: `src/screens/PlacePickerScreen.test.tsx`

**Interfaces:**
- Consumes: `MapPickCard` (Task 4), `PickerRow.description` and `.point` (Task 1).
- Produces:
  - `PlaceCardOverlay({ scheme, name, meta, description, actionLabel, onUse, onPage, onMap, onClose, bottomInset })`: a full-cover `Pressable` scrim (`theme.scrim`, the style `pickerCardScrim`) that closes on press, with `MapPickCard` on its bottom edge.
  - On Android, `BackHandler` closes it, and only while it is mounted.
  - The page's flow:
    - A place row's tap runs `Keyboard.dismiss()` and opens the card for that row and group.
    - *Use* → `completePlacePick(token, { id, name }, 1)` (without a request, `backToDives()`), inside `once`.
    - *See its page* → `router.push({ pathname: kind === 'site' ? '/site/[id]' : '/center/[id]', params: { id, pick: token, depth: '2' } })`, inside `once`.
    - *Show on map* → `router.push({ pathname: '/pick/site/map' | '/pick/center/map', params: { token, chosen: id } })`, inside `once`, and only when `row.point !== null`.
    - *Close* or the scrim → the card shuts, and the list is as it was.

- [ ] **Step 1: Write the failing tests:**
  - `a tap on a place opens its card and picks nothing` (`completePlacePick` not called; the name, the row's line and the description shown);
  - `Use this site picks it and closes the picker` (`completePlacePick('tok', { id, name }, 1)` once, even on a double press);
  - `the centre card says Use this centre`;
  - `See its page opens the place's page for the pick, two deep`;
  - `Show on map opens the map page with the place chosen`;
  - `a double press on See its page or Show on map pushes one page`;
  - `a place with no position has no Show on map`;
  - `Close and the dimmed list both shut the card, and the query stays`;
  - `the selected place's row opens its card too`;
  - `Create still goes straight to the create page`;
  - `opening the card puts the keyboard away` (`Keyboard.dismiss` spied);
  - `Android's back closes the card before the page` (`BackHandler` listener returns `true` while it is open).
  - Update `a double tap` › `on a row`: two taps on *Use* complete once.
- [ ] **Step 2: Run them to verify they fail.** Expected: FAIL.
- [ ] **Step 3: Implement the overlay and the page's card state.**
- [ ] **Step 4: Run** `npx jest src/screens/PlacePickerScreen.test.tsx`. Expected: PASS.
- [ ] **Step 5: Commit** `A tap on a place opens its card: its page, the map, or use it (#161)`

### Task 9: The map as a page of its own

**Files:**
- Create: `src/screens/PlacePickerMapScreen.tsx`, `src/app/pick/site/map.tsx`, `src/app/pick/center/map.tsx`
- Modify: `src/components/PickerMap.tsx`
- Test: `src/screens/PlacePickerMapScreen.test.tsx`, `src/components/PickerMap.test.tsx`

**Interfaces:**
- Consumes:
  - `pickerMapPlaces` with `query: ''` (Task 1);
  - `pickerMapOpening` and `needsPosition` (Task 2);
  - `depthParam` (Task 3);
  - `MapPickCard`'s `description` and `onPage` (Task 4);
  - `locationPermission`, `grantedPosition` and `useMapOpening`.
- Produces:
  - `PlacePickerMapScreen({ kind })` reads the params `token`, `chosen` and `depth` (default 2). Its parts:
    - **The layout** is the placing page's: `pickerBack` with `t('back.any')` → `router.back()` (it never forgets the token), the `pickerHeading` *Choose on the map*, then the map.
    - **Opening the map:** while the reads and any position are out, the page shows `styles.pickerMap`'s ground. Then it calls `open(pickerMapOpening({ chosen, selected, anchor, fix, dived }), every)`. It reads the position only when `needsPosition(...)`, and then only through `locationPermission() === 'granted'` → `grantedPosition()`.
    - **The card:** use → `completePlacePick(token, pick, depth)`. Its page → push the place page with `{ id, pick: token, depth: String(depth + 1) }`. A pin's *Create a site here* → push the create page with `{ token, name: '', latitude, longitude, depth: String(depth + 1) }`.
  - `PickerMap`:
    - drops the `query` and `near` props and the framing of what a search found;
    - gains `initialChosen?: string | null`;
    - passes `description` and `onPage(row)` to its place card;
    - gains the prop `onPage: (row: PickerRow) => void`.
  - The route files are thin wrappers like `pick/site.tsx`, with the same comment about untested route files.

- [ ] **Step 1: Write the failing tests:**
  - `shows Back, the title and the map, and no search`;
  - `Back goes back without forgetting the pick`;
  - `opens on the chosen place with its card open` (`chosen` param);
  - `opens on the held place without reading the position` (`grantedPosition` not called);
  - `with nothing held, reads a granted position and opens on it`;
  - `with nothing held and no access, asks only through the opening rule` (the `'ask'` path calls `roughPosition`);
  - `a mark's card picks the place and closes two screens`;
  - `a mark's card opens its page three deep`;
  - `a pin's Create a site here opens the create page three deep`;
  - `a map page pushed from a page two deep closes three` (`depth: '3'`).
  - PickerMap: drop *moves to the diver when Near me finds them*, *does not move for a fix it already had* and *frames what a search found*. Add `opens with initialChosen's card open` and `a place card offers its page`.
- [ ] **Step 2: Run them to verify they fail:** `npx jest src/screens/PlacePickerMapScreen.test.tsx src/components/PickerMap.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement the screen, the routes and the `PickerMap` changes.** The map's camera rule for a chosen place is the existing one (`CARD_REACH`, `CLEARANCE`).
- [ ] **Step 4: Run** `npx jest` and `npm run typecheck`. Expected: PASS, with no type errors left.
- [ ] **Step 5: Commit** `The picker's map is a page of its own (#161)`

### Task 10: DESIGN.md, the words that went, and the whole suite

**Files:**
- Modify: `DESIGN.md` (§0.6 picker section, §10), `src/i18n/en.ts`, `src/i18n/cs.ts`

- [ ] **Step 1: Remove the strings nothing reads any more.** These are `picker.nearMe`, `picker.map`, `picker.locationDenied`, `picker.locationServicesOff` and `picker.locationFailed`, checked with `grep -rn "picker.nearMe\|picker.map'\|picker.location" src`. Keep `picker.mapHint`, `mapHintFar`, `lookingNear`, `nothingNear` and `nearYou`.
- [ ] **Step 2: Rewrite §0.6's picker paragraphs** as the spec's section 7 lists:
  - no pill row; the map row;
  - the list with nothing typed and the near slot, with the row that asks and its states;
  - *a tap opens the card* in place of *The rows carry no mark (#5: a list picks on every row)*;
  - the card's description and links;
  - the map paragraph as the map page;
  - the centre page's footer;
  - pick depth.
- [ ] **Step 3: Add the §10 entries, dated 2026-12-16 (the owner's calls) and 2026-12-17:**
  - the card replaces the pick on the spot on this page (similar names);
  - the map is a page with no search, and *Show on map* joins the list to it;
  - both pills go, a granted position is read on opening (#158's rule, not a bent one), and the ask moved into the list;
  - the map opens on the held place before the position;
  - one place stands once (dedupe against what is shown);
  - `depth` replaces the fixed counts.
- [ ] **Step 4: Run CI's checks:** `npm run typecheck && npm run lint && npm test -- --ci`. Expected: all pass.
- [ ] **Step 5: Commit** `DESIGN.md: the picker's places, card and map page (#161)`

### Task 11: On the simulator

- [ ] **Step 1: Build the dev client from this worktree.** Use the project's usual flow (memory `ponor-issue-sessions`: Metro on port 8082+, a simulator of its own). Then open a dive form's *Site* and *Centre* rows.
- [ ] **Step 2: Check the spec's *Done when*, in dark and light:**
  - **with dives and access granted:** *Near you* leads and *Show all* works;
  - **with dives and access undetermined:** the row asks, and the sheet appears only on its press;
  - **with dives and access denied:** the row is at the end and opens Settings, and coming back with access on turns it into *Near you*;
  - **with no dives and no access:** the row and *Type a name*.
  Use a simulated location round Vis (`xcrun simctl location <udid> set 43.0616,16.1853`) and reset the privacy grants between cases (`xcrun simctl privacy <udid> reset location <bundle id>`).
- [ ] **Step 3: Check the card and the map page:**
  - a tap opens the card; *Use* picks;
  - *See its page* → *Use this site* returns to the form with the place;
  - *Show on map* → the map page with the place chosen → *Use* returns to the form;
  - on the map page a mark's card *See its page* → *Use* returns to the form;
  - a pin → *Create* returns to the form;
  - the centre picker the same way, with *Use this centre* on its page.
  Each pick must land on the form with nothing left stacked over it.
- [ ] **Step 4: Save screenshots** to the `pr-screenshots` branch under `issue-161/` for the PR body.

## After the merge (not part of this branch)

Move the board b161 to page B after strip 05 and redraw strip 05 as built in the same move. The kit is `.superpowers/kept/issue-161/canvas` (KEPT.md). Then tick nothing in #22 (#161 has no milestone), and clean up the worktree and the spike worktree.

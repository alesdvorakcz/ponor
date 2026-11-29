# Issue #30 — Pick or create a place on the map: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The site and centre pickers gain a *Map* mode (pick a mark, or tap the water to create a place there), and the *New dive site / centre* pages gain *Choose on map*, a placing screen where the pin stays in the middle and the map moves under it.

**Architecture:** Two pure domain modules decide what the map shows and where it opens (`domain/placePicker.ts` grows `pickerMapPlaces`; new `domain/pickerMap.ts`). `components/DiveMap.tsx` learns three things (a press on the water, a dropped pin, a centre you have dived with). The picker swaps its list for a new `PickerMap` body; a new `/pick/position` route returns a position to the create page through a token registry shaped like `navigation/placePick.ts`.

**Tech Stack:** Expo + TypeScript + expo-router, react-native-maps 1.27 (Apple Maps on iOS), Jest + @testing-library/react-native with the repo's `__mocks__/react-native-maps.js`, i18next (en + cs).

**Spec:** GitHub issue #30's body, section **"Decided on the design canvas (2026-11-29)"** (`gh issue view 30`), plus the approved board on the design canvas's *Work in progress* page (board `b30`; find the canvas with `/artifacts`, never link it from the repo). DESIGN.md §0.6 (the picker), §2.3 (picking and creating), §3 (the map), §0.5 (the 22 pt iOS mark box).

## Global Constraints

- Owner's picks: dropped pin **look A** (an ink pin, the only mark that points, tip on the spot); placing **look B** (the pin fixed in the middle, the map moves under it).
- Colour is depth only (§0.1): every new mark and pin is drawn in `fg` / `surface`; controls monochrome; the primary button is inverted ink (`action` / `actionFg`).
- Every painted View style comes from `makeStyles` (theme/styles.ts) — `src/testing/unexpectedGraphics` fails a test otherwise. Inline styles may carry geometry only.
- Any custom marker on iOS sits in the fixed 22 pt box (`MAP_PIN`) with its drawing absolutely positioned and overflowing it (DiveMap's `MapMarkItem` note); anything else draws off its coordinate.
- Pressing *Map* asks for the device's position **only when the map has nothing to frame**, through `roughPosition` (never `currentPosition`); the fix centres the map, is stored nowhere, and *Near me* stays off.
- Web: no *Map* pill and no *Choose on map* row (`Platform.OS === 'web'`; the web map is a stub).
- Every new string exists in `src/i18n/en.ts` and `src/i18n/cs.ts` with the issue's wording; the Czech is the issue's list.
- The location permission sentence (app.config.ts `locationWhenInUsePermission`) becomes exactly: `Ponor uses your location only when you ask: to pin a new dive site or centre where you are, or to find places near you.`
- Never run prettier on `src/components/DiveMap.tsx` (the repo has no prettier config; it reformats whole files). Comment lines stay ≤ 100 columns.
- CI's checks, run before every commit that ends a task: `npm run typecheck && npm run lint && npm test -- --ci`.
- Public repo: no canvas or artifact links, Supabase URLs or keys, or real personal data in code, commits or the PR.
- Work in the worktree `.claude/worktrees/issue-30` on branch `issue-30-map-picker`. A parallel session (#86, Expo SDK 58) edits `PlacePickerScreen.tsx` and `DiveFormScreen.tsx` on its own branch: rebase on `main` before opening the PR and resolve there.
- One PR, body `Closes #30`; DESIGN.md §0.6, §2.3, §3 and §10 updated in it.

## Review Focus

1. **A tap on a mark must not also drop a pin.** On iOS, react-native-maps calls `MapView.onPress` for a marker press too, with `nativeEvent.action === 'marker-press'`; a pin must be dropped only for a press on the map itself. (Task 3.)
2. **A tap on the water while zoomed far out must not create a place whose position claims precision it lacks** (M2l's 100 m rule). Zoomed out past `PLACING_MAX_DELTA`, the tap flies the camera in on that spot instead of dropping a pin, and placing's *Use this position* is disabled with a hint until zoomed in. (Tasks 2, 6, 8.)
3. **A location answer that lands after the diver left the page or switched *Map* off** must change nothing. (Task 7.)
4. **Coordinates that are missing, `NaN`, out of range, or garbage in a route param** never become a mark or a position. (Tasks 1, 6.)
5. **A chosen mark that the search then filters off the map** must not leave its card standing for a place the map no longer shows. (Task 5.)

---

### Task 1: The picker map's places (`pickerMapPlaces`)

**Files:**
- Modify: `src/domain/placePicker.ts` (extract the row builder inside `pickerGroups` to a module-level helper; add `pickerMapPlaces`)
- Test: `src/domain/placePicker.test.ts`

**Interfaces:**
- Produces: `export type PickerMapGroup = 'dived' | 'other' | 'near';` and
  `export interface PickerMapPlace { row: PickerRow; group: PickerMapGroup; point: MapPoint }` and
  `export function pickerMapPlaces(input: PickerInput): PickerMapPlace[]` — every readable place that matches `input.query` (`browseCatalogue`, as the list) **and has a usable point** (`pointOf`); `group` is `'near'` with `row.distanceKm` set when `input.near` is non-null (no radius limit on the map), else `'dived'` when `row.dived !== null`, else `'other'`. Order: dived first (as `pickerGroups` orders them), then the rest in `browseCatalogue` order. `row.selected` as in the list.

- [ ] **Step 1: Write the failing tests** in `placePicker.test.ts`, `describe('pickerMapPlaces')`:
  - `it('maps every positioned place, dived ones as dived with their history')` — catalogue of 3 sites (one with 2 logged dives, one never dived, one with `latitude: null`): result length 2, the dived one first with `group: 'dived'` and `row.dived.dives === 2`, the other `group: 'other'`.
  - `it('narrows to what the search finds, by any name a place goes by')` — `query: 'stone'` against a site whose `altNames` include `Stone Gate`: only it, `row.alsoCalled === 'Stone Gate'`.
  - `it('measures from the Near me fix at any distance')` — `near` set, a site 120 km away: present, `group: 'near'`, `row.distanceKm` ≈ 120.
  - `it('never maps a place whose coordinates are not a usable point')` — `latitude: NaN`, `longitude: 200`, and `latitude: 0, longitude: null` each yield nothing.
- [ ] **Step 2: Run** `npx jest src/domain/placePicker.test.ts -t pickerMapPlaces` — Expected: FAIL (`pickerMapPlaces is not a function`).
- [ ] **Step 3: Implement** `pickerMapPlaces` in `placePicker.ts`, reusing one extracted `rowOf(place, paired, distanceKm, ctx)` with `pickerGroups` so a list row and a map card can never describe a place differently. Existing `pickerGroups` tests must stay green unchanged.
- [ ] **Step 4: Run** `npx jest src/domain/placePicker.test.ts` — Expected: PASS (old and new).
- [ ] **Step 5: Commit** `git commit -m "Picker map: every positioned place, in the list's own rows (#30)"`

### Task 2: Where the picker's map opens, and when a point is precise enough (`domain/pickerMap.ts`)

**Files:**
- Create: `src/domain/pickerMap.ts`
- Test: `src/domain/pickerMap.test.ts`

**Interfaces:**
- Consumes: `regionFor`, `pointOf`, `MapPoint`, `MapRegion` (domain/mapSites.ts).
- Produces:
  - `export const PLACING_MAX_DELTA = 0.05;` — the widest `longitudeDelta` at which a tapped or centred point may be stored (about 4 km across a phone at 43°, so a fingertip is within ~50 m; M2l's 100 m rule). Docblock says so.
  - `export function preciseEnough(region: MapRegion): boolean` — `region.longitudeDelta <= PLACING_MAX_DELTA`.
  - `export function zoomTowards(point: MapPoint): MapRegion` — `regionFor([point])` (a single place's zoom, `MIN_REGION_DELTA`), which is precise enough by construction.
  - `export interface OpeningInput { fix: MapPoint | null; selected: MapPoint | null; anchor: MapPoint | null; dived: readonly MapPoint[] }` (`anchor` = the centre picker's paired site, null for the site picker).
  - `export function pickerMapOpening(input: OpeningInput): MapRegion | 'ask'` — first non-empty of: fix, selected, anchor, dived (`regionFor`); `'ask'` when all are empty. Single points open at `regionFor([p])`.
  - `export function refusedRegion(all: readonly MapPoint[]): MapRegion` — `regionFor(all)` or `WORLD_REGION` when empty.
  - `export const WORLD_REGION: MapRegion = { latitude: 20, longitude: 0, latitudeDelta: 140, longitudeDelta: 360 };`
- [ ] **Step 1: Write the failing tests**: `it('opens on the Near me fix before anything else')`, `it('opens on the selected place, then the anchor, then the dived places')`, `it('asks when there is nothing to frame')` (`pickerMapOpening({fix:null,selected:null,anchor:null,dived:[]}) === 'ask'`), `it('zooms a lone point to a single place\'s span')` (`latitudeDelta === 0.02`), `it('is precise enough at a single place\'s zoom and not at a country\'s')` (`preciseEnough(zoomTowards(p))` true; `preciseEnough({…, longitudeDelta: 3})` false), `it('falls back to the whole world when the phone holds no place')`.
- [ ] **Step 2: Run** `npx jest src/domain/pickerMap.test.ts` — Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `src/domain/pickerMap.ts` with the signatures above.
- [ ] **Step 4: Run** the same — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Picker map: where it opens, and when a point is precise enough to keep (#30)"`

### Task 3: `DiveMap` — a press on the water, a dropped pin, a centre you dived with

**Files:**
- Modify: `src/components/DiveMap.tsx` (props, `MapMarkItem`, a `DroppedPin` marker), `src/components/DiveMap.web.tsx` (accept and ignore the new props; keep `WebDiveMapMatchesNative` compiling), `src/theme/styles.ts` (new styles)
- Test: `src/components/DiveMap.test.tsx`, `src/theme/styles.test.ts`

**Interfaces:**
- Produces on `DiveMapProps`:
  - `onPressMap?: (point: MapPoint) => void` — called for a press on the map itself; **not** for `nativeEvent.action === 'marker-press'`.
  - `pin?: MapPoint | null` — draws the dropped pin (look A) with its **tip** on the point, in the 22 pt box on iOS (key `'dropped-pin'`, `zIndex` above every `MARK_Z`, not pressable, hidden from accessibility as a mark — the card announces it).
- Produces on `MapMark`: the `centers` member becomes `{ kind: 'centers'; dived?: boolean }`; `dived: true` draws the square filled with `fg`, edged `surface`, its shop glyph in `surface` (`mapSquareDived`, `mapSquareDivedGlyph`). MapScreen passes nothing and is unchanged.
- Produces in styles.ts: `MAP_PIN_HEAD = 23`, `MAP_PIN_HEIGHT = 38` and styles `mapDroppedPin`, `mapDroppedPinHead`, `mapDroppedPinDot`, `mapDroppedPinTip`, `mapSquareDived`; plus `export function DroppedPinDrawing({ scheme }: { scheme: ColorScheme })` exported from DiveMap.tsx so the placing screen (Task 8) draws the same pin as an overlay.
- [ ] **Step 1: Write the failing tests** in `DiveMap.test.tsx`:
  - `it('hands a press on the water to onPressMap as a point')` — fire the mocked `MapView`'s `onPress` with `{ nativeEvent: { coordinate: { latitude: 43.1, longitude: 16.2 } } }`; expect `onPressMap` called with `{ latitude: 43.1, longitude: 16.2 }`.
  - `it('does not hand a marker press to onPressMap')` — same with `action: 'marker-press'`; expect not called. *(Review Focus 1)*
  - `it('draws the dropped pin with its tip on the point, above every mark')` — `pin` set: a `Marker` with that `coordinate` whose `zIndex` exceeds `MARK_Z.mine`, drawing `mapDroppedPin`; none when `pin` is null.
  - `it('fills the square of a centre you have dived with')` — a `centers` mark with `dived: true` draws `mapSquareDived`; without it, `mapSquare`.
  - in `styles.test.ts`: the new styles take colours only from the theme (follow the file's existing `'a map mark'` describe).
- [ ] **Step 2: Run** `npx jest src/components/DiveMap.test.tsx src/theme/styles.test.ts` — Expected: the four new tests FAIL.
- [ ] **Step 3: Implement.** Edit DiveMap.tsx by hand or by script, never prettier. Wire `onPress` on `MapView` only when `onPressMap` is given. The pin's drawing: a 23 pt ink disc edged 2 pt `surface` with a 9 pt `surface` dot, over a tip drawn as a rotated square, the tip's point 38 pt below the head's top; on iOS place it in the 22 pt box with `bottom` so the tip lands on the box centre (the M3c/#84 measurement), on Android in a row anchored at the bottom centre.
- [ ] **Step 4: Run** the same — Expected: PASS; then the full DiveMap and MapScreen suites unchanged and green.
- [ ] **Step 5: Commit** `git commit -m "Map: a press on the water, a dropped pin, and the centre you dived with (#30)"`

### Task 4: The pick card (`MapPickCard`)

**Files:**
- Create: `src/components/MapPickCard.tsx`
- Modify: `src/theme/styles.ts` (styles `mapPickCard`, `mapPickCardHead`, `mapPickCardName`, `mapPickCardMeta`, `mapPickCardClose`, `mapPickCardButton`, `mapPickCardButtonLabel`, `mapPickCardButtonDisabled`)
- Test: `src/components/MapPickCard.test.tsx`

**Interfaces:**
- Produces: `export function MapPickCard(props: { scheme: ColorScheme; name: string; meta: string | null; action: string; onAction: () => void; onClose?: () => void; disabled?: boolean; bottomInset: number }): JSX.Element` — the sheet ground (`sheet` token), 16 top radius, name (Archivo SemiBold 18/22), meta (Plex Mono 11.5 muted), *Close* in the back control's face when `onClose` is given, and one 48 pt inverted-ink button; `disabled` greys the button (`mapPickCardButtonDisabled`, `accessibilityState.disabled`) and ignores presses.
- [ ] **Step 1: Write the failing tests**: `it('names the place, its line and the action')`, `it('closes only when it can be closed')` (no `onClose` → no *Close*), `it('ignores a press while disabled')`, and an `unexpectedGraphics` check over the rendered tree (as the other component suites do).
- [ ] **Step 2: Run** `npx jest src/components/MapPickCard.test.tsx` — Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `MapPickCard.tsx` and its styles. *Close* uses the existing `common.close` key if present, else add `common.close` (en *Close*, cs *Zavřít*).
- [ ] **Step 4: Run** the same — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Map pick card: a place, its line, one action (#30)"`

### Task 5: The picker's *Map* mode — marks, choosing, *Use this site*

**Files:**
- Create: `src/components/PickerMap.tsx`
- Modify: `src/screens/PlacePickerScreen.tsx` (a *Map* pill after *Near me*, `mapOn` state, render `PickerMap` instead of the `FlatList` while on), `src/theme/styles.ts` (`pickerMap`, `pickerMapHint`, `pickerMapHintText`), `src/i18n/en.ts` + `cs.ts`
- Test: `src/screens/PlacePickerScreen.test.tsx`, `src/components/PickerMap.test.tsx`

**Interfaces:**
- Consumes: `pickerMapPlaces` (Task 1), `DiveMap` + `onPressMap`/`pin`/`dived` (Task 3), `MapPickCard` (Task 4), `formatPickerMeta`, `formatDiveMarkLabel`, `formatSiteMarkLabel`, `formatCenterMarkLabel`.
- Produces: `export function PickerMap(props: { kind: PlaceKind; scheme: ColorScheme; places: readonly PickerMapPlace[]; region: MapRegion; wording: PickerWording; onUse: (row: PickerRow) => void; onCreateAt: (point: MapPoint) => void; bottomInset: number }): JSX.Element`. Marks: a dived site → `kind: 'mine'`, `badge: String(row.dived.dives)`; another site → `'community'`; a centre → `'centers'` with `dived: row.dived !== null`. `name` = `row.name ?? unnamed…()`. Choosing a mark shows `MapPickCard` with `formatPickerMeta(row, group, kind, wording)` and *Use this site* / *Use this centre*; the action calls `onUse(row)`. A chosen point under the card's area is brought clear of it with `moveTo` (reuse the `SHEET_CLEARANCE` idea: centre the camera a quarter-span south of the point).
- New keys: `picker.map` (*Map* / *Mapa*), `picker.mapHint` (*tap a mark to pick it · tap the water for a new one* / *klepnutím na značku ji vyberete · klepnutím na vodu přidáte novou*), `picker.useThisCenter` (*Use this centre* / *Použít toto centrum*); reuse the site page's `…useThisSite`.
- [ ] **Step 1: Write the failing tests** in `PlacePickerScreen.test.tsx`, `describe('the map (#30)')`:
  - `it('offers Map beside Near me, inverted while on')` — press *Map*: `accessibilityState.selected` true; the list is gone and a `MapView` is drawn.
  - `it('draws your sites with their count and the rest hollow')` — a dived site → a mark labelled `formatDiveMarkLabel(name, 2)`; an undived one → `…, dive site`.
  - `it('picks a mark through the same path as a row')` — press a mark, then *Use this site*: the request's `onPick` gets `{ id, name }` once and `router.dismiss(1)` is called.
  - `it('says a mark’s line as its list row does')` — the card's meta equals the row's meta for the same place.
  - `it('closes the card when the search takes its mark off the map')` — choose a mark, type a query it does not match: no card. *(Review Focus 5)*
  - `it('moves the map to show what the search found')` — type a query whose only match is outside the opening region: `moveTo` is called with `regionFor` of the matches' points; a query matching nothing moves nothing.
  - `it('fills the square of a centre you have dived with')` — centre picker, a centre with a logged dive → its mark has `dived: true`.
  - `it('draws no Map pill on the web')` — `Platform.OS = 'web'`: no *Map*.
- [ ] **Step 2: Run** `npx jest src/screens/PlacePickerScreen.test.tsx -t "the map"` — Expected: FAIL.
- [ ] **Step 3: Implement** `PickerMap` and the picker's pill/state. Opening region for now: `pickerMapOpening` with `fix`, `selected` and `dived` (Task 7 adds the ask). The pill reuses the `pickerNearMe*` styles (same control, second instance).
- [ ] **Step 4: Run** the picker and PickerMap suites — Expected: PASS, the existing picker tests unchanged.
- [ ] **Step 5: Commit** `git commit -m "Picker: a Map mode that picks a mark the way a row does (#30)"`

### Task 6: Tap the water — a pin, *Create a site here*, and the create page opening on it

**Files:**
- Modify: `src/components/PickerMap.tsx`, `src/screens/PlacePickerScreen.tsx` (`newPlaceHref` takes an optional point), `src/screens/NewPlaceScreen.tsx` (read `latitude`/`longitude` params as the starting position), `src/i18n/en.ts` + `cs.ts`
- Test: `src/screens/PlacePickerScreen.test.tsx`, `src/screens/NewPlaceScreen.test.tsx`, `src/components/PickerMap.test.tsx`

**Interfaces:**
- Consumes: `preciseEnough`, `zoomTowards` (Task 2); `onPressMap`, `pin` (Task 3).
- Produces: `newPlaceHref(kind, token, name, at?: MapPoint): Href` adding `latitude` and `longitude` params as decimal strings; `export function pointFromParams(latitude: string | undefined, longitude: string | undefined): MapPoint | null` in `src/navigation/placePick.ts` (null unless both parse as finite numbers within ±90 / ±180).
- New keys: `picker.newSiteHere` / `picker.newCenterHere` (*A new site here* · *Nová lokalita tady* / *A new centre here* · *Nové centrum tady*), `picker.createSiteHere` / `picker.createCenterHere` (*Create a site here* · *Vytvořit lokalitu tady* / *Create a centre here* · *Vytvořit centrum tady*), `picker.zoomInToPin` (*zoom in to drop a pin* · *přibližte mapu, chcete-li umístit špendlík*) — the hint while zoomed out (owner to confirm, see the handoff).
- [ ] **Step 1: Write the failing tests**:
  - `PickerMap`: `it('drops a pin where the water is tapped and offers to create a place there')` — region at a single place's zoom; `onPressMap(p)` → a pin at `p` and a card titled *A new site here* with `formatCoordinates(p)`; pressing *Create a site here* calls `onCreateAt(p)`.
  - `PickerMap`: `it('flies in instead of pinning while zoomed out')` — region `longitudeDelta: 3`: `onPressMap(p)` → no pin, `moveTo` called with `zoomTowards(p)`. *(Review Focus 2)*
  - `PickerMap`: `it('moves the pin on a second tap and drops the chosen mark')`.
  - Picker: `it('opens the create page with the pinned point and the typed name')` — `router.push` with `{ pathname: '/site/new', params: { token, name: 'Kut', latitude: '43.09847', longitude: '16.24955' } }`.
  - NewPlaceScreen: `it('starts on the position it was opened with')` — params carry a point: the card's meta reads `formatCoordinates(...)` and *Country* is looked up for it.
  - NewPlaceScreen: `it('starts empty on a point that is not one')` — `latitude: 'abc'`, `latitude: '95'`, one half missing: no position. *(Review Focus 4)*
- [ ] **Step 2: Run** those suites filtered to the new names — Expected: FAIL.
- [ ] **Step 3: Implement**; coordinates in params with 5 decimals (the app's `formatCoordinates` precision, ~1 m).
- [ ] **Step 4: Run** the three suites — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Picker map: tap the water to create a place there (#30)"`

### Task 7: Nothing to frame — asking for the rough location, and the refusal

**Files:**
- Modify: `src/screens/PlacePickerScreen.tsx`, `app.config.ts` (the permission sentence), `src/i18n/en.ts` + `cs.ts` only if a new key is needed (none expected: the refusal reuses `refusalSentence`)
- Test: `src/screens/PlacePickerScreen.test.tsx`, `src/app.config.test.ts` or wherever the purpose string is pinned today (`grep -rn "locationWhenInUsePermission" src`)

**Interfaces:**
- Consumes: `pickerMapOpening`, `refusedRegion` (Task 2); `roughPosition` (platform/location.ts); `refusalSentence` (already in the screen).
- Produces: a `MapOpening` state in the picker: `{ state: 'framed'; region } | { state: 'asking' } | { state: 'refused'; reason: PositionRefusal; region }`. While `'asking'` the map area shows nothing but the ground and *Map* reads *Locating…*; `'refused'` shows the refusal sentence in `pickerNote` and the map at `refusedRegion(points of every place)`.
- [ ] **Step 1: Write the failing tests**:
  - `it('asks for the rough location only when the map has nothing to frame')` — no dives, nothing selected, Near me off: press *Map* → `roughPosition` called once; with a dived positioned site instead → not called.
  - `it('opens on the fix, and leaves Near me off')` — resolve `{ found: true, … }`: the `MapView`'s `initialRegion` centres on it; *Near me* `selected` false.
  - `it('opens zoomed out under the refusal sentence when refused')` — resolve `{ found: false, reason: 'denied' }`: the denied sentence is shown and the region frames every positioned place.
  - `it('drops a fix that lands after Map was switched off or the page closed')` — switch *Map* off (or unmount) before resolving: no state change, no error. *(Review Focus 3)*
  - purpose string test: equals the Global Constraints sentence.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** with the screen's existing `alive` ref and a `locating`-style ref so a second press while asking asks nothing.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Picker map: ask for the rough location when there is nothing to frame (#30)"`

### Task 8: Placing — `/pick/position`, the pin in the middle, *Use this position*

**Files:**
- Create: `src/navigation/positionPick.ts`, `src/app/pick/position.tsx` (wrapper, no test — repo convention), `src/screens/PlacePositionScreen.tsx`
- Modify: `src/theme/styles.ts` (`placePosition`, `placePositionMap`, `placePositionPin`), `src/i18n/en.ts` + `cs.ts`
- Test: `src/navigation/positionPick.test.ts`, `src/screens/PlacePositionScreen.test.tsx`

**Interfaces:**
- Produces in `positionPick.ts`, mirroring `placePick.ts` (module registry, settled tokens, idempotent completion, a lost token still closes):
  `export interface PositionPickRequest { kind: PlaceKind; name: string; start: MapPoint | null; onPlace: (point: MapPoint) => void }`,
  `export function openPositionPicker(request: PositionPickRequest): void` (pushes `/pick/position?token=…`),
  `export function positionPickRequest(token: string): PositionPickRequest | null`,
  `export function completePositionPick(token: string, point: MapPoint): void` (calls `onPlace` once, then `router.back()`),
  `export function forgetPositionPick(token: string): void`.
- Produces: `export default function PlacePositionScreen(): JSX.Element` — `‹ Cancel`, the title *Where is the site?* / *Where is the centre?*, the hint pill *move the map to put the pin on the site* (centre: *…on the centre*), a `DiveMap` of the kind's catalogue (marks inert: `onSelect` does nothing) in the flow above a `MapPickCard` (no *Close*) named after the place, its meta the settled centre's `formatCoordinates`, action *Use this position*, disabled with meta `placing.zoomIn` while `!preciseEnough(region)`. `DroppedPinDrawing` sits over the map's centre, `pointerEvents="none"`. Opens on `start` at `zoomTowards(start)`, else the picker's opening rule (dived places of that kind; else the rough-location ask of Task 7).
- New keys: `placing.titleSite` / `placing.titleCenter` (*Where is the site?* · *Kde je lokalita?* / *Where is the centre?* · *Kde je centrum?*), `placing.hintSite` / `placing.hintCenter` (*move the map to put the pin on the site* · *posuňte mapu, aby špendlík byl na lokalitě* / *…on the centre* · *…na centru*), `placing.use` (*Use this position* · *Použít tuto polohu*), `placing.zoomIn` (*zoom in to place it precisely* · *přibližte mapu pro přesné umístění*).
- [ ] **Step 1: Write the failing tests**:
  - `positionPick.test.ts`: `it('delivers a position once and goes back once')`, `it('ignores a settled token')`, `it('goes back on a token it never saw')`.
  - `PlacePositionScreen.test.tsx`: `it('opens on the page’s pin when it holds one')`, `it('shows where the pin is once the map comes to rest')` (fire `onRegionChangeComplete` with a region → the card's meta is its centre's coordinates), `it('keeps Use this position off until zoomed in close enough')` *(Review Focus 2)*, `it('hands the centre back and closes')` (`onPlace` called with the region centre), `it('draws every place but opens none of them')`, `it('forgets the request when the diver leaves')`.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** the module, route and screen.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Placing: the pin stays in the middle and the map moves under it (#30)"`

### Task 9: The create pages — *Choose on map*, and *Pinned on the map*

**Files:**
- Modify: `src/screens/NewPlaceScreen.tsx` (the Position card becomes two rows; `positionSource: 'device' | 'map' | null`), `src/theme/styles.ts` (`newPlacePositionRow`, `newPlacePositionDivider`), `src/i18n/en.ts` + `cs.ts`; Map tab empty sentences in `en.ts`/`cs.ts` that name only *Use current position*
- Test: `src/screens/NewPlaceScreen.test.tsx`, `src/screens/MapScreen.test.tsx` (the empty sentence)

**Interfaces:**
- Consumes: `openPositionPicker` (Task 8).
- Produces: *Choose on map* row (folded-map glyph, meta *drop a pin where it is*) under *Use current position*, hidden on web; on a placed point: `setPosition(point)`, `positionSource = 'map'`, the altitude offer cleared (it was about the old position), `setMatches([])` (as `locate` does); the row then reads *Pinned on the map* with `formatCoordinates`. A new device fix sets `positionSource = 'device'` and the map row returns to *Choose on map*. Pressing it while saving or locating does nothing.
- New keys: `newPlace.chooseOnMap` (*Choose on map* · *Vybrat na mapě*), `newPlace.dropAPin` (*drop a pin where it is* · *označte místo na mapě*), `newPlace.pinnedOnMap` (*Pinned on the map* · *Označeno na mapě*). The Map tab's four "no position yet" sentences add *or “Choose on map”* after *“Use current position”* in both languages.
- [ ] **Step 1: Write the failing tests**: `it('offers Choose on map under Use current position')`, `it('opens placing on the page’s own pin')` (`openPositionPicker` called with `start` = the position), `it('takes a placed position, says it was pinned on the map, and drops the altitude offer')`, `it('goes back to Choose on map after Use current position')`, `it('offers no Choose on map on the web')`; MapScreen: the empty sentence names both ways.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the NewPlace and Map suites — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "New place: Choose on map, and a position pinned on it (#30)"`

### Task 10: DESIGN.md, the simulator, the PR

**Files:**
- Modify: `DESIGN.md` (§0.6 the picker's pills and map; §2.3 picking on the map, creating at a pin, placing; §3 the picker's map beside the Map tab's; §10 a #30 entry with the owner's picks A + B, his location call, and the zoom rule)
- Test: none new — CI's checks and the simulator

- [ ] **Step 1:** Update DESIGN.md sections above, citing the issue's decisions, no links.
- [ ] **Step 2:** Run `npm run typecheck && npm run lint && npm test -- --ci` — Expected: all green.
- [ ] **Step 3:** On the iOS simulator (dev build, Metro on 8082+ from the worktree), dark and light, English and Czech, as a guest: the five board states (map on, a mark chosen, a pin dropped, nothing to frame → ask / refuse, placing B and back on the page). Check the dropped pin's tip sits on the tapped point and that a mark tap drops no pin. Signed-in checks need the owner's account: list them under *Not checked* if he is not available.
- [ ] **Step 4:** Rebase on `main` (the #86 session may have merged), rerun Step 2, push, open the PR `Picker: pick or create a place on the map (#30)` with `Closes #30`, screenshots on the `pr-screenshots` branch, *Not checked* stated.
- [ ] **Step 5:** After merge: move board `b30` to *C · Finding things* on the canvas.

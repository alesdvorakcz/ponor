# *Show where I am* on the Map tab and the picker's map — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Map tab and the picker's map page show where the diver is and bring the map back there in one press, with the control the placing page has since #162.

**Architecture:** The placing page's locate moves into a hook, `useLocate`, that all three maps use; each screen says how to find, where its camera is and where to go. The capsule's action is built in one function. The marks' `zIndex` go below 0, where Apple's dot lies, so the dot is over them.

**Tech Stack:** Expo + TypeScript, React Native, react-native-maps (iOS), MapLibre (web), Jest + @testing-library/react-native.

**Spec:** `docs/superpowers/specs/2026-12-18-show-where-i-am-design.md` (read it first; this plan argues from it). Issue #159's *Decisions* is the owner's record.

## Global Constraints

- Only a press may raise the system's location sheet. Opening a map, drawing the dot and coming back to the app only read.
- No new words: `placing.showWhereIAm`, and `roughPositionRefusalSentence` for the two new maps.
- No colour or size literals in components. The dot's blue is the system's, by name (`PlatformColor('systemBlue')`), iOS only.
- `PlacePositionScreen.test.tsx` passes without an edit.
- CI's checks: `npm run typecheck` (first `npx expo customize tsconfig.json` in a fresh worktree), `npm run lint`, `npm test -- --ci`.
- Repo text is English. Commits are public: no artifact links, no personal data.

## Review Focus

1. **Access turned off in Settings while the map is on the diver:** the dot goes, and the glyph goes off with it. Test in Task 3 (Map tab) and Task 4 (picker).
2. **The press while the catalogue is still landing, with no site held yet:** the map goes to the diver at the opening's own 100 km, not to nowhere. Test in Task 3.
3. **The last kind switched off while the phone looks:** the map is gone when the answer comes; nothing throws, and the glyph is not left on over the next map. Test in Task 3.
4. **Two refusals in a row, then a fix:** one sentence at a time, and none after the fix. Test in Tasks 3 and 4.
5. **A pin dropped on the picker's map, then the press:** the pin and its card go, so *Create a site here* can never speak of a point off the screen. Test in Task 4.

---

### Task 1: The fresh fix, the standing-on rule, and one locate for three maps

**Files:**
- Modify: `src/platform/location.ts`, `src/domain/mapOpening.ts`, `src/screens/PlacePositionScreen.tsx`, `src/components/symbolName.test.tsx` (its `LOCATE_GLYPH` import)
- Create: `src/hooks/useLocate.ts`, `src/components/locateAction.ts`
- Test: `src/platform/location.test.ts`, `src/domain/mapOpening.test.ts`, `src/hooks/useLocate.test.tsx`

**Interfaces (produces):**
- `location.ts`: `freshRoughPosition(): Promise<PositionOutcome>` — `roughPosition` without the last known position. Both share one private function; `roughPosition`'s own tests stand.
- `mapOpening.ts`: `centredOn(region: MapRegion, at: MapPoint): boolean` — the centre within 1/20 of `latitudeDelta` and of `longitudeDelta` of `at`, the longitude difference taken the short way round.
- `useLocate.ts`:
  - `useLocate(options: { find: () => Promise<PositionOutcome>; camera: () => MapRegion | null; go: (fix: LocatedFix) => void; opened?: MapPoint | null }): { granted: boolean; fix: LocatedFix | null; refusal: PositionRefusal | null; locating: boolean; locate: () => void; forgetRefusal: () => void }`
  - `LocatedFix = { latitude: number; longitude: number; altitude?: number }`
  - `opened` is a position the map's opening already found: it stands in for `fix` until a locate finds one, and its arrival reads the permission again (the opening's ask may just have been granted). The placing page does not pass it.
  - `find`, `camera` and `go` are read at the moment they are needed, not as of the press, so a site that lands while the phone looks is counted.
  - `standingRefusal(opening: PositionRefusal | null, now: { fix: LocatedFix | null; granted: boolean }): PositionRefusal | null` — the opening's refusal while nothing outdates it (#162's rule, moved).
- `locateAction.ts`: `LOCATE_GLYPH` (moved), `locateAction({ on, locating, onPress }: { on: boolean; locating: boolean; onPress: () => void }): CapsuleAction` — key `'locate'`, `selected: on ? true : undefined`, `running: locating`.

- [ ] **Step 1: Failing tests.**
  - `location.test.ts`, *a fresh rough position*: `never takes the last known position` (`mockLastKnown` resolves a fix, `mockFix` another: the outcome is `mockFix`'s, `mockLastKnown` not called, `mockFix` called with `{ accuracy: Balanced }`); `accepts a coarse fix` (3000 m → found); `gives up after ten seconds` (`timedOut`); `servicesOff` and `denied` without touching the receiver; a throw → `failed`.
  - `mapOpening.test.ts`, *centredOn*, on a region 1° by 1°: true at the centre; true 0.049° off and false 0.051° off, for latitude and for longitude; true for a region centred at −179.99 and a point at 179.99; false for the same centre distance once the region is 0.1° wide.
  - `useLocate.test.tsx` (a bare component that calls the hook; `locationPermission` and `useForegroundReturn` mocked): `two presses in one frame ask once`; `a fix goes there, with the go of the latest render`; `moved while the phone looked: kept, and no go`; `a refusal stands until a fix`; `forgetRefusal takes it away`; `a grant on return takes away denied and servicesOff, and leaves timedOut`; `a read older than an answer is dropped`; `an unknown read changes nothing`; `an opened position stands in for the fix, and reads the permission again`; `an answer after unmount does nothing`.
- [ ] **Step 2:** `npx jest src/platform/location.test.ts src/domain/mapOpening.test.ts src/hooks/useLocate.test.tsx` → the new ones fail.
- [ ] **Step 3: Implement**, moving `PlacingMap`'s code and its comments into the hook. `PlacingMap` keeps `cameraNow`/`toCamera`, `onYou` (50 m, `onYourPosition`) and its note, and passes `find: currentPosition` and a `go` that records the camera and flies (`zoomTowards`).
- [ ] **Step 4:** the three files, `PlacePositionScreen.test.tsx` (unedited) and `symbolName.test.tsx` pass.
- [ ] **Step 5: Commit** `One locate for every map, with a fresh rough fix (#159)`.

### Task 2: The dot over the marks, in the system's blue

**Files:**
- Modify: `src/components/mapMarks.tsx` (`MARK_Z`, `PIN_Z` and their notes), `src/components/DiveMap.tsx`, `src/components/DiveMap.web.tsx`
- Test: `src/components/DiveMap.test.tsx`

**Interfaces (produces):** `MARK_Z = { community: -3, centers: -2, mine: -1 }`; `PIN_Z` stays 4; `DOT_Z = 0` (where Apple draws its own; the web's dot takes it); `webZ(z: number): number` in `mapMarks.tsx`, `z + 10`, the web's lift.

- [ ] **Step 1: Failing tests:** `every mark lies under the phone's dot, and the dropped pin over it` (each marker's `zIndex` < `DOT_Z` < the pin's); `in a browser nothing falls behind the map` (`webZ` of every `MARK_Z` > 0, and the order marks < dot < pin holds through it); `the dot is the system's blue on iOS` (the map's `tintColor` equals `PlatformColor('systemBlue')`), and undefined with `Platform.OS` `'android'`.
- [ ] **Step 2:** run `npx jest src/components/DiveMap.test.tsx` → fail.
- [ ] **Step 3: Implement.** `tintColor` is typed `string`, so the cast sits in one named constant with the reason beside it: the Map tab's map otherwise inherits the native tab bar's ink. The `MARK_Z` note says what was measured on iOS 27: `layer.zPosition` 0 is the dot's, and a press on the dot still reaches the mark.
- [ ] **Step 4:** `DiveMap.test.tsx`, `src/domain/mapLabels.test.ts` and `PickerMap.test.tsx` pass.
- [ ] **Step 5: Commit** `The phone's dot over the marks, in the system's blue (#159)`.

### Task 3: The Map tab

**Files:**
- Modify: `src/screens/MapScreen.tsx`, `src/hooks/useOpeningView.ts`, `src/theme/styles.ts` (`MAP_CAPSULE_GLYPHS = 2`)
- Test: `src/screens/MapScreen.test.tsx`, `src/hooks/useOpeningView.test.ts`

**Interfaces:**
- Consumes: `useLocate`, `locateAction`, `centredOn`, `freshRoughPosition`.
- Produces: `useOpeningView(...)` returns `{ region: MapRegion | null; around: MapPoint | null }`, `around` being the diver's position when the map opened on it.

- [ ] **Step 1: Failing tests.** In `MapScreen.test.tsx` the mocks gain `freshRoughPosition` and `useFocusEffect` (runs the effect; a helper calls its cleanup, the tab being left), and `openLayers` finds the filter by its label. New, under *Show where I am*:
  - `stands before the filter, while there is a map`: labels in order `['Show where I am', 'Choose what the map shows']`; with every kind off only the filter.
  - `a press asks, turns the ring, and goes around the diver`: `cameraOf` equals `aroundRegion(fix, every site with a position)`; `showsUserLocation` true after it.
  - `stands on while the map is on the diver, and off once it is moved`: selected after the press; not after `regionChangeComplete` a quarter of the span away; selected again when brought back.
  - `stands on when the map opened around the diver`: no dives, `grantedPosition` found, permission `granted`.
  - `access turned off: no dot, and the glyph off`.
  - `says why it was refused, in the list's words`: each of `denied`, `servicesOff`, `failed`; two refusals leave one sentence; a fix takes it away; leaving the tab takes it away.
  - `closes the open sheet when it goes to the diver`, and `leaves it on a refusal`.
  - `with no site held yet, goes to the diver all the same`: equals `aroundRegion(fix, [])`, while the download runs.
  - `the last kind switched off while the phone looks`: no throw; switched back on, the glyph is not selected.
  - `a map opened from a place's page has it`.
  - Changed: *reserves exactly the header width* expects 2 glyphs; *from its one button* names both.
- [ ] **Step 2:** `npx jest src/screens/MapScreen.test.tsx src/hooks/useOpeningView.test.ts` → fail.
- [ ] **Step 3: Implement.** `locatable` and `readPermission` go for the hook. `rememberCamera` also sets a boolean, `onDiver = granted && here !== null && centredOn(settled, here)`, so the tab repaints only when it changes. `go` records the destination as the camera, closes the sheet and flies. The refusal is a `mapNotice` before the failures. The screen's closing comment about the seams says the locate now lives here too.
- [ ] **Step 4:** both files and `src/theme/styles.test.ts` pass.
- [ ] **Step 5: Commit** `Show where I am on the Map tab (#159)`.

### Task 4: The picker's map page

**Files:**
- Modify: `src/screens/PlacePickerMapScreen.tsx`, `src/components/PickerMap.tsx`, `src/hooks/useMapOpening.ts`
- Test: `src/screens/PlacePickerMapScreen.test.tsx`, `src/components/PickerMap.test.tsx`

**Interfaces:**
- Consumes: `useLocate`, `standingRefusal`, `locateAction`, `centredOn`, `freshRoughPosition`.
- Produces:
  - `useMapOpening`: the open state gains `around: MapPoint | null`; `open(rule, every, around?: MapPoint | null)`; an `'ask'` that is answered sets it to the fix.
  - `PickerMap`: props `showsUserLocation: boolean` and `onCamera: (region: MapRegion) => void` (every settle and every move it makes), and a ref handle `PickerMapHandle = { goTo: (region: MapRegion) => void }` that puts an open card or pin away and moves.

- [ ] **Step 1: Failing tests.**
  - `PickerMap.test.tsx`: `goTo moves the map and puts a card away`, `… and a dropped pin`; `reports where it goes, at once`; `draws the dot when told to`.
  - `PlacePickerMapScreen.test.tsx`: `one glyph at Back's level once the map is open, none before`; `the dot only while access is granted, and opening never asks`; `a press goes to one place's view of the fix`; `stands on after it, off once moved, off when access is turned off`; `stands on when it opened on the diver` (a granted fix, and an ask that was answered); `refused: the newest sentence only, over the opening's, and none after a fix`; `a dropped pin goes when the map goes to the diver`.
- [ ] **Step 2:** run both → fail.
- [ ] **Step 3: Implement.** The capsule as on the placing page (`capsuleLayer`, `capsuleColumn`).
- [ ] **Step 4:** both pass, with `PlacePositionScreen.test.tsx`.
- [ ] **Step 5: Commit** `Show where I am on the picker's map (#159)`.

### Task 5: The records

**Files:** Modify: `DESIGN.md` (§0.6's map and capsule entries, §3's location line, §4.1's table, §10 with the #158, #161 and #162 lines that left this here), and code comments that say the locate is the placing page's alone (`grep -rn "#159" src DESIGN.md`).

- [ ] **Step 1:** write §10's entry: pick A and why not B or C; the fresh fix and why; the glyph only with a map, a departure from the board; the dot's order and blue, and how each was measured; what was dropped.
- [ ] **Step 2:** `grep -rn "#159" src DESIGN.md` leaves no line that still promises it. `npx jest src/testing` (the documentation checks) passes.
- [ ] **Step 3: Commit** `DESIGN.md: where you are, on every map (#159)`.

### Task 6: The whole of it

- [ ] **Step 1:** CI's three checks, typecheck, lint and tests side by side.
- [ ] **Step 2: A fresh reviewer** on the whole branch (`origin/main..HEAD`), with the spec and this plan. Fix what is real, with a test that was red first.
- [ ] **Step 3: The simulator**, a position simulated, dark English and light Czech: on the Map tab before, found, moved and refused; the glyph standing on with the tab bar over the map; the dot in a town; the picker's map found and refused; the placing page as it was. Screenshots of invented data only.
- [ ] **Step 4: The web export:** the press, a refusal, the dot over the marks.
- [ ] **Step 5:** rebase on `origin/main`, run the checks again, and ask the owner before pushing.

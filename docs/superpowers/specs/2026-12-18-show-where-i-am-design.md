# *Show where I am* on the Map tab and the picker's map (#159): design

2026-12-18 · the look is the owner's, approved on board b159 (pick A) and recorded in the issue's *Decisions*. This file is how it gets built.

## Intent

On every map in the app the diver sees where they are and gets the map back there in one press. The placing page has that since #162. This brings the same control to the Map tab (and so to a map opened from a dive or a place's page, which is the same screen) and to the picker's map page (#161), and puts the phone's dot where it can be seen.

**Not here:** the map following the diver as they move; listing the places near on the picker's map (its list has *Places near you*); Android's dot (Android comes after the App Store release).

## Approaches

- **A · One hook for the three maps (taken).** The locate that `PlacePositionScreen` holds today (the permission read, the guard against two taps, the late answer, the refusal and when it goes) moves into `useLocate`, and the three screens use it. Its races were found in #162's review, and a second and third copy would have to be kept right by hand (§4.1). The placing page's own tests pass unchanged, which is the proof that nothing there moved.
- **B · Copy the placing page's code into the two screens.** Touches no reviewed code, but writes one rule three times.
- **C · The library's own button** (`showsMyLocationButton`). Android only.

## The parts

**`useLocate`** (`src/hooks/useLocate.ts`). The screen gives it how to find (`find`), where the camera is, and where to go with a fix (`go`). It answers `granted` (draw the dot), `fix`, `refusal`, `locating` and `locate`. The rules are #162's, unchanged: reading the permission never asks; a read older than a locate's answer is dropped; a press while one is out does nothing; a fix that answers after the diver has gone on (moved the map, or opened or placed something on it since the press) leaves the map alone; a granted permission on return takes away a refusal that was about permission.

**The capsule's action** (the glyph, its label, the ring, standing on) is made in one place too, and `LOCATE_GLYPH` moves there from the placing page.

**The fix: rough, and fresh.** `roughPosition` may answer with a position up to ten minutes old. That is right for a list that reaches 50 km and wrong here: after ten minutes in a boat the picker's view, 2 km across, would open without the dot in it. The button asks for a new fix at the same rough accuracy, with the same ten seconds and the same refusals, and still never refuses one as too rough. The lists and the maps' openings keep `roughPosition` and `grantedPosition` as they are.

**Standing on.** The glyph stands on while the map's centre is on the fix, within a twentieth of what the map shows (a pure rule in `domain/`). So it is on after a press, on when the map opened around the diver, off once they move the map, and on again if they bring it back. A change of zoom alone keeps it on, as on the placing page. The Map tab repaints when this changes, not on every pan.

**The Map tab** (`MapScreen`):
- The capsule is *Show where I am*, then the filter. `MAP_CAPSULE_GLYPHS` becomes 2, which is what makes the header's room.
- A press goes to `aroundRegion(fix, every site held)`, the opening's own rule (#158).
- The refusal stands in the map's notice, in `roughPositionRefusalSentence`'s words. It goes on a found fix, on access given back, or when the diver leaves the tab: the tab is never closed, so a *Try again* would otherwise stand there for good.
- An open sheet closes when the map leaves for the diver, since its place is no longer what the map shows.
- **The glyph is drawn only while there is a map.** With every kind switched off, or nothing to draw, the screen shows a sentence and no map, and a press would have nothing to move. The filter keeps its place. The board said *on every branch*; this departs from it.

**The picker's map page** (`PlacePickerMapScreen`, `PickerMap`):
- The capsule stands alone at the level of *‹ Back*, at the end of the page's column, as on the placing page, once the map is open.
- The dot is drawn while access is granted.
- A press goes to `zoomTowards(fix)`, the page's own opening on a position, and puts an open card away (a dropped pin with it).
- The note under the title says one refusal, the newest: a locate's over the opening's, as on the placing page.

**The dot** (`DiveMap`, `mapMarks.tsx`). The library gives a mark `zIndex` as its layer's height, and Apple's dot lies at 0.
- `MARK_Z` becomes −3, −2, −1 (a site, a centre, your own), which keeps the marks' order and puts the dot over them. The dropped pin stays above both.
- In a browser the dot is our own element. The same numbers must not fall behind MapLibre's canvas there, so `DiveMap.web.tsx` lifts them all by a constant.
- On iOS the map is told the system's own blue by name (`PlatformColor('systemBlue')`, no literal). Without it the Map tab's dot inherits the tab bar's ink.
- Measured on the iOS 27 simulator before this was written, dark and light: the dot lies over the marks, is blue, and a press on it opens the mark beneath.

**Words:** none new. `placing.showWhereIAm` and the `picker.location*` sentences serve all three maps.

## What holds it

- **`useLocate`:** the two taps in one frame, the late answer, the moved map, the dropped read, the refusal that a grant takes away. The placing page's tests pass unchanged.
- **The standing-on rule:** on the fix, just inside and just outside the twentieth, across the 180° line.
- **The fresh fix:** never takes the last known position; every refusal.
- **Map tab:** the press asks and goes around; the dot is drawn after it; each refusal's sentence and when it goes; the sheet closes; no glyph without a map; a map opened from a place's page has it.
- **Picker's map:** the press and where it goes; one note at a time; a card and a pin put away; no capsule before the map is open.
- **The marks:** every mark's order is below 0 and the pin's above, and in a browser none is below the canvas's.
- **On the simulator**, with a simulated position, dark and light, English and Czech: each state on both maps; the glyph standing on over the tab bar, where Apple's centre is not the frame's; the dot in a town full of centres. **In a browser:** the press, a refusal, the dot over the marks.

## Records

- **DESIGN.md §0.6:** the capsule on the three maps, the dot's place and colour. **§4.1:** `useLocate`, and that the fresh fix is a press's. **§10:** pick A and why, the fresh fix, the glyph only with a map, what was dropped. The lines that left this to #159 (#158, #161, #162) say it is done.
- **After the merge:** board b159 moves to page C, and strips 05 and 09 are redrawn as built.

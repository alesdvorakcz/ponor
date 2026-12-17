# New place: *Who sees it* in the form, one row for the position, the map as the way to it (#162): design

2026-12-17 · the look is the owner's, approved on board b162 (round 3) and recorded in the issue's *Decisions*. This file is how it gets built.

## Intent

The create page (*New dive site*, *New dive centre*, and the same page as *Edit* and *Suggest a correction*) stops spending a quarter of the screen on a footer and a position card. *Who sees it* joins the form's flow at its end. A press of *Save* that cannot share asks what to do instead of a quiet button and a line about a choice the diver may not have scrolled to. The position becomes one row, and the map page (#30) becomes the one way to set it: it shows where the phone is and brings the map there in one press, and hands back the GPS altitude when the pin is placed on the phone's own position.

**Not here:** the Map tab's and the picker's own locate control and dot (#159, which reuses this capsule), typed coordinates (§9's shelf), anything on the server (a shared place still needs a position there; nothing in `supabase/` changes).

## Approaches

- **A · Change the pages in place, widen two shared parts (recommended).** `NewPlaceScreen` moves the chips into the form, drops `PositionCard` for one row, and asks on *Save*. `ConfirmSheet` takes a list of acts instead of one, so the question is the sharing confirmation's own sheet (#54). `PlacePositionScreen` gains the capsule and the locate, and `positionPick` carries an optional altitude back. `ActionCapsule` learns a running state, so the ring turns in a capsule glyph the same way it does in a card row (#153).
- **B · A shared `LocateControl` built now for all three maps.** Tempting, since #159 will want it, but #159 still has open questions for the Map tab and the picker (a rough or a precise fix; whether locating lists the places near, #161). Building their control here would decide them without a board. Rejected: the capsule action and its running state are the reusable part, and A builds exactly those.
- **For the question:** a new sheet, or `ActionsSheet` (glyph rows, a title). Rejected: the board draws `ConfirmSheet`'s grammar (a muted line, plain acts, a separate *Cancel*), and two sheets for "are you sure about sharing" would be one idiom too many.

## The create page (`NewPlaceScreen`)

### *Who sees it* ends the form

- The chips (`OptionChips`, *Who sees it* / *Who sees your changes* on *Suggest*) are the form's last child, after the last group, for whoever has them today (a signed-in diver; not a guest). In the form they sit in `formField`'s own padding and hairline, so the alignment fault of the issue's comment goes with the footer.
- Their line is the field's caption, under the chips, as any field's caption. The suspended line (#57) is still said in ink; every other line is muted. The line never speaks of a position any more (below).
- The footer keeps the button and what belongs to it: the near-match rows and a failed save (`notice`, unchanged), and on *Suggest* the *Change something or write a note to send it* line, which stays over its button and comes onto the footer's column (no padding of its own beyond the footer's).
- With the keyboard up, the chips end the form and the footer follows them (#154), so the chips and *Save* still end the page together. Nothing in `FormPage` changes.

### *Save* asks when a shared place has no position

- `canSave` keeps only the name: *Save* is live as soon as there is a name, for everyone. `sharingLine` loses the `needsPosition` row (and its `hasPosition` input); `newPlace.sharing.needsPosition` goes from both languages.
- A new pure rule, `asksForPosition(sharing, hasPosition)` in `domain/placeSharing.ts`: true exactly when the chips say *Everyone* and the page holds no position. A guest (`sharing` null) and a suspended diver (*Only me* forced) are never asked.
- A press of *Save* that the rule catches writes nothing, runs no near-match check, and opens `ConfirmSheet` with the line `newPlace.askPosition.<kind>` and two acts, then the sheet's own *Cancel*:
  - *Set position* (`newPlace.setPosition`): the map page, exactly as the position row opens it. Back on the form, the point is shown and nothing is saved until *Save* is pressed again.
  - *Save for me only* (`newPlace.saveForMeOnly`): the chips turn to *Only me*, and the save runs at once with *Only me* (the same save, with the choice handed in, so it does not wait for a re-render). On *Edit* of a private place this is the place's starting choice, so the status is not restated (`editSharing` null), as today.
  - *Cancel*, the scrim, Android's back: the form, untouched.
- The question asks on *Edit* too: a diver sharing their own private place that has no position. A place in review always has a position (the server's rule), so it is never asked there. *Suggest* has no such rule and never asks.
- While the sheet is open nothing else on the page acts (`inFlight` is not taken: the sheet is modal, and a closed sheet leaves the page as it was).

### One row for the position

- The *Position* heading (`newPlaceSectionHeader` and its title over the card) goes.
- **No position:** one card in today's card frame (`newPlacePositionCard`), one row: the glyph `SET_POSITION_GLYPH` (`mappin.and.ellipse` / `pin_drop`), *Set position*, under it *on the map, where you are or anywhere* (`newPlace.setPositionHint`), and the page mark ›. It opens the map page (`chooseOnMap`).
- **A position:** a plain form row like *Country* under it: the label *Position* (`newPlace.position`, kept), the coordinates in mono (`formatCoordinates`), and the page mark beside them, value and mark travelling together. The whole row is one press, announced as *Position, 43.06160, 16.18530*, and opens the map page on the pin.
- Shut while a save is out (as the card is today).
- `PositionCard`, the *Use current position* row, `locate`, `locating`, `positionNote`, `positionSource` and the `busy={locating}` on *Save* all go: the phone is never asked from this page. The *was* line and the own-version line under the position stay where they are, under the row.
- *Choose on map*'s hand-back (`onPlace`) gains the altitude (below): a point with an altitude sets the offer and opens *The site* so the offer is in sight; a point without one clears the offer, as today.

### Words (en / cs)

New: `newPlace.setPosition` *Set position* / *Nastavit polohu* · `newPlace.setPositionHint` *on the map, where you are or anywhere* / *na mapě, kde právě jste, nebo kdekoli* · `newPlace.askPosition.site` *Others can find a site only by its position. Without one it stays yours alone, and you can share it later from its page.* / *Ostatní lokalitu najdou jen podle polohy. Bez ní zůstane jen vaše a sdílet ji můžete později z její stránky.* · `newPlace.askPosition.center` *Others can find a centre only by its position. Without one it stays yours alone, and you can share it later from its page.* / *Ostatní centrum najdou jen podle polohy. Bez ní zůstane jen vaše a sdílet ho můžete později z jeho stránky.* · `newPlace.saveForMeOnly` *Save for me only* / *Uložit jen pro mě*.

Gone (both languages): `newPlace.useCurrentPosition`, `newPlace.asksThePhone`, `newPlace.chooseOnMap`, `newPlace.dropAPin`, `newPlace.pinnedOnMap`, `newPlace.sharing.needsPosition`, and any other key only the old card read (`form.locating` stays if anything else reads it).

## The map page (`PlacePositionScreen`)

### The dot

`showsUserLocation` is true while location access is granted: read with `locationPermission()` when the page opens and again on a return to the foreground (`useForegroundReturn`), as the Map tab does, and set true after a locate succeeds. Reading never asks. On the web, the browser's own permission state, through the same function.

### *Show where I am*

- An `ActionCapsule` with one action, top right of the page at the level of *‹ Cancel* (`capsuleFloat`), the glyph `LOCATE_GLYPH` (today's `CURRENT_POSITION_GLYPH`, `location` / `near_me`, moved here and still pinned by `symbolName.test.tsx`), labelled *Show where I am* / *Ukázat, kde jsem* (`placing.showWhereIAm`).
- A press is the diver's own act, so it may ask: `currentPosition()`, unchanged (precise, 20 s, the 100 m rule, the iOS altitude). While it looks, the capsule's glyph is a `BusyRing` (`CapsuleAction.running`, new) and a second press does nothing.
- **Found:** the map moves to the fix at a single place's view (`zoomTowards(fix)`, through `DiveMap`'s `moveTo`), which is precise enough, so *Use this position* is live there (`chosen` counts a fix as the diver's choice, as it counts the page's own pin). The dot shows from then on.
- **On you:** while the pin is within 50 m of the fix (`distanceKm`, new constant `ON_YOUR_POSITION_M = 50`), the capsule's glyph stands on (`selected: true`) and the card's line ends in *· your position* / *· vaše poloha* (`placing.yourPosition`). Moving the map away turns both off; the fix is kept, so moving back turns them on.
- **Refused:** the refusal sentence `positionRefusalSentence(reason)` (today's words for *Use current position*) in the page's note under the title, where the opening's rough refusal stands today; a locate's refusal replaces the opening's. The map still moves by hand. A later successful locate clears it.
- Opened on the page's pin (from the map's pin, *Edit*, *Suggest*, a point already set), the map stays on that pin; nothing locates on its own.

### The altitude handed back

- `completePositionPick(token, point, altitude?)` and `onPlace(point, altitude?)`: the altitude is the fix's (`PositionOutcome.altitude`, so iOS only and vouched for) and is handed back only when *Use this position* is pressed with the pin within 50 m of that fix. Otherwise nothing, and the form clears its offer.
- On the form the offer reads as today: *Use GPS altitude · 312 m* under *Altitude*, never written without a tap (#31).

## Shared parts

- **`ConfirmSheet`:** `actions: readonly { key: string; label: string; onAction: () => void }[]` in place of `actionLabel` / `onAction`. Each act calls its own `onAction`, then `onClose`; one act per opening, as now (the ref guards every act). A hairline above each act. Its two callers (`PlaceStateSection`, `PlaceTopWord`) pass one act.
- **`ActionCapsule`:** `CapsuleAction.running?: boolean`: the ring (18) in the glyph's place, `accessibilityState.busy`, and the press ignored. Nothing else changes for the other capsules.
- **`positionPick`:** the optional altitude, as above.

## Tests

- `placeSharing.test.ts`: `canSave` by the name alone; `sharingLine` without the position row; `asksForPosition`'s table (guest, suspended, *Only me*, *Everyone* with and without a position).
- `NewPlaceScreen.test.tsx`: the chips after the last group and not in the footer (signed in), none for a guest; the line as the chips' caption, ink when suspended; *Save* live with a name and no position; the question on *Everyone* + no position, nothing written, no near-match check; *Set position* opens the map and writes nothing; *Save for me only* writes a private place; *Cancel* writes nothing; *Edit* of a private place asks; a guest and a suspended diver are never asked; the card with no position, the row with one, each opening the map on the right start; an altitude handed back sets the offer and opens *The site*; none clears it; *Suggest*'s line in the footer; the old card's words appear nowhere.
- `PlacePositionScreen.test.tsx`: the dot only when granted (never a request on open); the capsule and its label; a press asks through `currentPosition`, turns the ring, moves the map, makes *Use this position* live; *your position* and the selected glyph within 50 m, gone beyond; the refusal sentence; the altitude handed back within 50 m, not beyond, not without a fix; opened on a pin, it stays.
- `ConfirmSheet`, `ActionCapsule`, `positionPick` tests follow their changes; the two `ConfirmSheet` callers' tests keep passing unchanged in what they assert.
- `pressableParity.test.ts` and `symbolName.test.tsx` follow the moved and new glyphs and rows.

## DESIGN.md

§0.6's create page: *Position* (one row, the card with none), *Who sees it* (the end of the form, the question on *Save*), *Who sees your changes* (the end of the form). §0.6's map page and the marks table (› on *Set position* and the *Position* row, the capsule). §2/§7's passages on *Use current position* (it goes; the map page's *Show where I am* is the one press that asks for a stored pin's fix; the location-row and permission notes count the controls that ask). §10, a new entry: #162, the owner's calls of 16 and 17 December, each with what it bends or reverses (#54's 1 A and 2b A, #19's and #30's two-row card), #31's offer now from the map, #159's part for the map page done here. The module table: `positionRefusal`'s caller is the map page.

On merge: the board moves to page B after strip 06, and strip 06 is redrawn as built, with its *Changed on purpose* list.

## Checked

On the simulator with a simulated location, dark and light, English and Czech, signed in and as a guest: a site from a dive (no position, the question and each of its acts), a site from the map's pin, the map page (the dot, the capsule, found, refused, *your position*), the altitude offer after placing on the phone's position, *Edit* and *Suggest*, the keyboard up. On the web: the create page and the map page's capsule.

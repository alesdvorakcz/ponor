# A button that waits says so (#153): design

2026-12-13 · the look is the owner's, picked on board b153 (A · A · A) and recorded in the issue. This file is how it gets built.

## Intent

Someone who presses a button and has to wait sees at once that the press landed and that something is happening. The look exists already (§0.6, *Waiting and acting are one pattern*: the button keeps its word and gains a ring, the others dim), but only in the admin area and on the account screen. After this, it is the look of every wait in the app, and the next button anyone writes has it without copying anything.

**Not here:** a new look, a delay before the ring, a ring on anything that only writes to the phone, and #152's changes to the sign-in page.

## Approaches

- **A · One shared button, and every full-width button in the app uses it (recommended).** `AdminButton` is already that button; it leaves the admin folder as `ActionButton`, and the thirteen files that draw their own inverted button use it. About 25 files, most of them a mechanical swap. A source test then holds that no screen draws one of its own.
- **B · The ring only where it is missing.** `ActLabel` in New place, a `running` prop on the pill. About 6 files. Every screen keeps its own copy of the button, so the next one that waits is silent again, which is how this issue came to be.

## The parts

**`ActionButton`** (`src/components/ActionButton.tsx`, `AdminButton` moved and renamed; the admin files change their import).

- `kind`: `primary` · `secondary` · `text`, as today.
- `running: boolean`, **required**: this button's own act is on its way. Ring before the word, shut, says *busy* to a screen reader. Required so that whoever writes a button has to answer whether it waits.
- `busy`: another act of the screen is on its way. Shut and dimmed to 0.35.
- `unavailable` (new): not possible yet, such as no name to save. Shut and dimmed to 0.35, which New place, the report page and the map card each do with a style of their own today.
- `disabled`: shut, drawn as it is, as today. For a write to the phone that is over before a dim could be read.
- At rest the word is the bare `Text` it is today, not a row with one thing in it. Beside the ring the word may shrink, so a long one at a large text size wraps instead of running out of the button.

**Where it goes in:** `EmptyState`, `MailLinkPage`, `MapPickCard`, `NewPasswordForm`, `AccountScreen` (*Sign in* / *Create an account*, the switch under it, *Back to sign in*), `AddProfileScreen`, `AdminScreen`, `CertificationScreen`, `DiveFormScreen`, `DiveSiteScreen`, `GearItemScreen`, `NewPlaceScreen`, `ReportScreen`. `ActLabel` stays for the two account controls with a shape of their own (*Sign out*, *Remove it from this phone*). The rail's *New dive* keeps its own drawing, because its word and its plus are animated; the source test names it as the one exception.

**`OutlinePill`** gains `running`: the ring (18) 8 before the word, the pill at full ink, shut, *busy*. A pill that is shut and not running dims to 0.4, as today.

**Settings.** The pressed pill runs, every other act pill dims, as today. The words after the pills go, and *Importing…* under the import pill with them; the result of the last import is cleared when a new one starts. Three texts and two styles go with them.

**New place, Edit, Suggest.** Save is an `ActionButton`; its word no longer changes (*Saving…* goes), so *Save anyway* stays *Save anyway* while it saves. While the phone is finding the position, Save dims: it is shut then already and does not show it.

**Position.** *Use current position*: the ring stands in the arrow's 20 wide box, *Locating…* stays under it, and only that row says *busy* (today *Choose on map* says it too). The picker's *Near me* and *Map*: the ring before the word, the word stays. The placing page's *Locating…* over the map is not a button and stays.

## What holds it

- `ActionButton` and `OutlinePill`: running, waiting for another act, unavailable, at rest.
- One test per act with the answer held open: export, import, start over, delete, save a site, use current position, *Near me*, *Map*. The ring is inside the control that was pressed and nowhere else, the control says *busy*, and both are gone when the answer comes or fails.
- *Send report* and *Save dive* show no ring.
- `pressableParity.test.ts` gains the source rule: `styles.action` is drawn by `ActionButton` and the rail alone.
- The tests that look for *Saving…*, *Preparing…*, *Deleting…* and *Importing…* are rewritten to the ring; none is dropped.
- On the simulator: dark and light, English and Czech, a large text size, *Reduce motion* on.

## Records

DESIGN.md §0.6 (the pattern is the whole app's; *Near me* and *Position* no longer swap their words) and §10 (the three picks, no delay and the measurement behind it, *Send report* left out, one button for the app). After the merge the board moves to page F, where the shared controls live, and the strips that show these screens are redrawn as built.

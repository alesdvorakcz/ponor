# A way to put the keyboard away (#154): design

2026-12-14 · the look is the owner's, picked on board b154 and recorded in the issue. This file is how it gets built.

## Intent

Someone filling a form on an iPhone can close the keyboard from any field, step between fields without reaching for the next row, and start typing after a value instead of in front of it. While they type, the form has the room the Save button used to take.

**Not here:** the search page and the pickers (they have their own field and already close on a drag), the admin area (a browser), a new look for sign-in (#152).

## Approaches

- **A · One page component for every form (chosen).** `FormPage` holds what seven screens each write out today: the keyboard lift, the scroll, the footer and where it stands, and now the bar. The rule "Save at the bottom, or last on the page while the keyboard is up" is written once, and the gear and certification pages, which never had the lift, get it by using it.
- **B · The bar and the footer rule added screen by screen.** Fewer lines moved, the same rule in seven places. Two of those screens missed the last such rule (M3m's lift), which is how their Save came to be under the keys.
- **C · `react-native-keyboard-controller`.** Brings a bar with the same three controls, and a native dependency with a new build for something the app can draw itself.

## The parts

**`FormPage`** (`src/components/FormPage.tsx`). Takes the way out (`top`), the page, an optional `notice` (a failed save, which stands over the footer) and an optional `footer`. Keyboard away: scroll, notice, footer on the screen's bottom edge, as today. Keyboard up: notice and footer are the scroll's last things, without the hairline, and the bar stands on the keys. The scroll is `RevealingScrollView` with `keyboardDismissMode="on-drag"`. Used by the dive form, New place, Report, sign-in, New password, Certification, Gear item, and Settings (no footer there: its one text field is a number pad nothing closes).

**`KeyboardBar`** (`src/components/KeyboardBar.tsx`). iPhone only, 48 tall (§0.5's floor). Two arrows and *Done*; no arrows when the page has one text field; an arrow with nowhere to go dims.

**The walk** (`FocusChain`). It knows the order, the fields on screen and now the field the diver is in, so it can answer both arrows. A page names its order; the dive form moves focus through react-hook-form as before, the others through the field itself. `WalkField` is a `FormField` that takes its place in the walk. The return key steps on the other pages too, as it does on the dive form.

**The number pad.** iOS draws a floating *Next* on a pad whose field asks for one. On iOS the pads stop asking; Android keeps its key.

**The caret** (`caretAtEnd.ts`, used by `FormField` and the pressure slots). iOS reports the caret right after the focus, and reports `0` when the press landed in the empty part of a right-aligned row. That first report is answered by moving the caret after the value. Any later press is the diver's own.

## What holds it

- `FormPage`: where the footer and the notice stand with the keyboard up and down; the scroll closes the keyboard on a drag.
- A source test: no screen but `FormPage` and the search pages uses `KeyboardAvoidingView` or draws `formFooter` beside a text field.
- `KeyboardBar`: both arrows, the ends, one field, *Done*, not on Android.
- `FocusChain`: the step back, the field the diver is in, a field that leaves the screen.
- Per page: the arrows visit every text field in the order it is drawn.
- The caret: the first report only, never a block of text, never an empty field.
- The simulator, dark and light, English and Czech: every page with the keyboard up and after *Done*.

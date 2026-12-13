# Ponor in a wide window (#143) — design

Issue #143, with the owner's decisions in its body (*Decided on the board (2026-12-13)*). The canvas board `b143` (*Work in
progress*: strip 1 = A, strip 2 = B, strip 3 = B, strip 10 = the iPad) is the visual target. This document says how it is
built.

**Changed after the approval**, all the owner's calls with the build on an iPad in front of him, and written into the
sections below: an iPad held upright has the rail too, folded, so only a phone keeps the system's bar; no *P* on the folded
rail; where the whole rail has no room it opens over the page as a drawer; the fold slides.

## Why

At `ponor.app` the app is a phone's one column, as wide as the window: a label stands a whole screen from its value, buttons
run 1,250 px, and the tabs lie along the bottom of a window that has width to spare and little height. Opened on a laptop it
does not look like the designs. An iPad held sideways has the same trouble.

## Goals

- Everywhere but on a phone, in a browser and on an iPad, the four tabs are a rail on the left that stays on **every** page
  of the app.
- Every page reads at a fixed measure in the middle of what the rail leaves; Dives, Stats, the dive and the empty logbook use
  two columns where they fit; the Map takes everything.
- Turning an iPad, or dragging a browser window across a line, keeps the page, the place it was scrolled to and anything
  half-written. A dive that was being read stays open.
- A phone looks and behaves exactly as today.

## Non-goals

- Filters, a new search (#165), a new structure for Settings (#163), the words *on this phone* (#140).
- The wider rail and list strip 16 draws from 2,200, and the wider list strip 17 draws beside a folded rail.
- Android tablets. The same code serves them, and Android 16 turns an app on a large screen whatever its orientation lock
  says (the build targets SDK 36), so one would get the rail. Nothing here is checked on one; that belongs to the first
  Android build.
- Asking before a half-written site, centre, gear item, certification or report is left. Only the dive form asks today; the
  others leave on *Cancel* without a word, and the rail leaves them the same way.
- The admin area. It keeps its own rail and its own 360 list; the app's rail is not drawn on `/admin`.
- Keyboard shortcuts.

## Anti-goals

- A second drawing of any page. A wide page is the phone's components, placed differently.
- A layout change that unmounts a screen: that is how a half-written dive would be lost.
- A wheel that does nothing because the pointer stands beside the column.

## Approaches considered

1. **Where the rail lives.** (a) **In the root layout, beside the root `Stack`** — *picked*. It covers no page and no page
   covers it. Proven by a throwaway spike on 2026-12-13, on an iPad simulator (iOS 27.2) and in a browser export: the rail
   stays over a pushed form, and the form's values survive a turn both ways. (b) As the tab navigator's own bar, moved to the
   left: little to build, but the form, a site and the account are pushed over the tabs and would cover it. (c) iPadOS's own
   sidebar (`sidebarAdaptable`): only iOS 27 opens it by itself (`preferredPlacement`), it has (b)'s fault, and no place for
   *New dive*.
2. **What happens to the navigator's own bar.** (a) **The same navigator, with its bar hidden** — *picked*: `hidden` on
   `NativeTabs`, no bar from the browser's `Tabs`. (b) Another navigator while the rail is up: the tabs would remount on
   every turn.
3. **How a page gets its measure.** (a) **The scroll view stays as wide as the page and its content is a centred column** —
   *picked*. Pinned bars (the form's *Save dive*, the search field) centre their content the same way. (b) One wrapper 640
   wide around every page in the root layout: one change instead of twenty, but the page then scrolls only with the pointer
   over the column, and the scroll bar stands in the middle of the window.
4. **What decides two columns.** (a) **The width of the pane the page stands in** — *picked*, so the dive behaves the same
   beside the list and on a page of its own. (b) The window's width: needs a second number for every place a dive can stand.

## The window

One pure function owns every line (`src/hooks/useWideLayout.ts` grows into it): given the window's width and whether the
diver folded the rail, it answers

| | |
|---|---|
| **rail: none**, the navigator's own bar | width < 600 |
| **rail: narrow**, 72 | 600–1,099, or folded by hand |
| **rail: full**, 220 | ≥ 1,100 |
| **wide** (list beside dive, the two-sided empty logbook) | ≥ 900 |

Cards in place of sheets go with the rail, not with *wide*. 600 is under the narrowest window iPadOS draws the system's bar
at the top of (half of a 13″ iPad is 678), and over any phone held upright. A 13″ iPad upright (1,032) is wide and has the
folded rail: 72, the list, the dive.

**The pane** a page stands in is the window less the rail, less the list when the page is Dives' second pane: one function
answers it. **Two columns start at a pane of 880 in a wide window**, one number for Stats and the dive, and grow to 924 and
912. 880 is what a full rail leaves at 1,100, and that is the point: the pane shrinks by 148 there, and with a higher line
the second column would come at 996, go at 1,100 and come back at 1,144. So it comes once, at a window of 952, and beside the
list at 1,472 (1,324 with the rail folded).

Every screen asks these functions, never `useWindowDimensions` with a number of its own.

## The rail

`AppRail`, drawn by `src/app/_layout.tsx` to the left of the `Stack`, below the migration gate. `StartPage` and
`OpenElsewhere` return before it and have none; `/admin` has none. The `Stack`'s own container keeps its place in the tree
whether or not the rail is drawn, which is what keeps every screen mounted through a turn.

**Look.** Strip 1 A. The ground, a hairline on the right, *Ponor*, four rows of 48 with their glyph and word, and *New dive*
at the foot as the one inverted button. The open tab's row stands on `surface` in `fg`; the rest are `fgMuted`. Narrow: the
glyphs alone and a plus, each still 48 and each still named to a screen reader. Glyphs and words come from
`navigation/tabs.ts`; the button says the form's own title (*New dive*, *Nový ponor*). The styles are the admin rail's
(`adminRail…`) under names both use. No new word to read, no new colour.

**Folding** (the owner's calls, 2026-12-13, the first while this was being built; they replace *a button that folds the rail*
among the non-goals). A control in the rail's head, the glyph of strips 15 and 17, beside *Ponor* and, folded, alone over the
glyphs, on a 48 square (§0.5) where the canvas has 44. **From 1,100**, where the whole rail fits, it folds it to the 72 of
glyphs and back, and the page takes the 148. The choice is this device's, in the local `settings` table, and is read before
anything is drawn, so the rail never opens wide and folds itself; a window with no fold to offer waits for nothing. **From 600
to 1,099** it opens the whole rail over the page as a drawer: the page keeps its place under the sheets' scrim, and the rail
folds once a row or *New dive* is pressed, on a press beside it, on Esc, on Android's Back, on a screen reader's escape, or when
the window gets the room. Not remembered. The control's two names are spoken only: *Collapse the menu* / *Expand the menu*,
*Sbalit menu* / *Rozbalit menu*.

**The slide.** 220 ms, easing out, for the press alone; a window that changed by itself jumps, and so does everything under
*Reduce motion*. The words fade, *New dive* turns into its plus. The width is laid out frame by frame on the UI thread
(Reanimated), so a page beside the rail moves with it, and the pages hear of the fold a step after the rail, so that their own
redrawing does not hold it up.

**Which row is marked.** The tab the page was opened from: the open tab of the `(tabs)` route under the pushed pages. When
there is none under them (a link, a reload in a browser), the page's own family says: a dive and search are Dives; a site, a
centre, a region and their lists are Map; the account, gear and certifications are Settings; a picker is Dives.

**A press on a row.** If the tabs are the top of the root stack, `router.navigate(tab)`. Otherwise `router.dismissTo(tab)`,
which drops the pages above the tabs. Both are needed, and the spike is why: `navigate` from a pushed page puts a *second*
set of tabs on top of it, so the form stays alive underneath and never asks; `dismissTo` between two tabs does nothing. With
`dismissTo` the form's existing guard (`usePreventRemove`) asks before anything is lost, and *Discard* lands on the tab that
was pressed. **And a third case**: after a reload or a link there may be no tabs underneath, and then `dismissTo` replaces
only the page on top, so a form under an open picker would stay alive and never ask. There the press replaces the whole stack
with the tab, and the form is asked once, before any of it goes. One function owns all three (`openTab`, in
`src/navigation/`). A press on the marked row while a page is above it returns to the tab's first page; with nothing above
it, nothing happens.

**New dive is absent** while any page in the root stack is a task with its own inverted button, and while the logbook is
empty or not yet read. The tasks: `dive/new`, a dive's `edit`, `fill` and `profile`, a site's or centre's `new`, `edit`,
`suggest` and `report`, `gear/*`, `certification/*`, `pick/*` and `account`. Asking the whole stack rather than the page on
top is what keeps it away from a site's page opened out of the picker (which has its own *Use this site* at the foot), and
from offering a second new dive over an unsaved one. Save and Cancel go back to the page *New dive* was pressed on, as
`leaveTo` already does.

**On an iPad.** The rail takes its top clearance from `useSafeAreaInsets({ cornerAdaptation: 'vertical' })`, so *Ponor*
stands below the window's own buttons when Ponor is one of several windows. The pane beside the rail gets its own
`SafeAreaProvider`, so a page there never clears something only the rail touches.

## The pages

**The column.** 640, centred, in any pane wider than that, at every window width: so an upright iPad gets it too, its Dives
list included. Outside the column stand only the maps, the list when it is beside a dive, and the two-column pages. Section
rules and row hairlines end with the column, as the board draws them. The pickers are pages like any other, and the map
inside a picker (`pick/position`, and the place pickers' *Map*) keeps to the column.

**Dives.** The list is 372 (360 today; the admin's list keeps 360, so the two stop sharing one style). Beside it stands the
open dive: the one that was pressed, or, until one is, the first row of the list. *Select a dive to see its details* goes,
with its words in both languages. The open dive's row stands on `surface` and says it is selected to a screen reader. When
the open dive goes from the list, deleted here or by a sync, the one under it opens, or the one above when it was the last.
The capsule keeps search, and loses its + while the rail is there.

*Turning.* The list and the dive stand in one tree that the window only rearranges, so neither remounts and the list keeps
its place; today `wide` returns a differently nested tree and both would. When the window stops being wide, a dive that was
pressed stays on screen as the page, with the way back to the list where a pushed dive has it; one that only opened by itself
gives way to the list. Turned back, the same dive is open beside it.

**A dive.** Two columns, up to 912, under the map card, the profile and *Imported from*, which keep the full width. Left: *On
this dive*, *Conditions*, *Site & centre*, *Notes*. Right: *Date & time*, *Depth & duration*, *Gas & cylinders*, *Equipment &
people*. Every group the one column draws is in exactly one of the two, in the same order within it. A dive with none of the
left groups stays one column.

**The empty logbook.** When wide, two halves in a measure of 892 (404 and 392, 64 between them, and the app's 16 on each
side): on the left the teaching block, whole, with no trimming; on the right *Log your first dive*, and for a guest *or* and
the account card, as #24 orders them. Nothing is pinned to the foot. The half scrolls as one page if the window is too low
for it.

**Stats.** Two columns, up to 924, under the chips: the tiles and the depth bands on the left (536 at the full width, giving
way in proportion below it), countries and gas on the right. A period with no country section has gas alone on the right.

**The maps.** The whole pane: the Map tab, and the map opened from a dive, a site or a centre, which is the same screen. Beside
the rail a pressed place is a card: 372 wide, at most 420 high, 24 from the bottom left corner, never over the map's title, a hairline and radius 16, its
dives scrolling inside. The camera's shift that keeps an opened place clear of a sheet (§10, a quarter of the span) stays as
it is: beside the narrow rail the middle of the map can be as little as 18 px from the card.

**Sheets.** Wherever the rail is, the ⋯ menu, a field's explanation, the map's layers, the pairing of a gas and the confirm sheet are
cards in the middle of the window, 400 wide, over the same scrim. The words and the buttons are the phone's. Esc closes them
in a browser, as `Modal`'s `onRequestClose` already does there. The questions before something is lost (*Discard this dive?*,
a delete) stay the system's and the browser's own, through `confirmDestructive`, as §10 has it.

## Left to the builder

- How the column reaches twenty screens: a style composed into each content container, or a small component for it. It has to
  keep approach 3 (a): the scroll view as wide as the page.
- How the rail learns the logbook is empty, as long as it does not load the whole logbook a second time to count it.
- Names and file boundaries. The order of the work, with two fixed points: the rail and `openTab` come first, because
  everything else stands in what they leave; and the phone's screens must not change in any step.

## How it is checked

- **Tests, red first.** The window function at each line (599/600, 899/900, 1,099/1,100);
  the pane at each line, and a sweep of every browser width from 320 to 2,600 in which the second column appears once and
  never goes; which tab is marked, for every route in `src/app`, so a route added later fails until it is placed; when *New
  dive* is absent, over the same list; `openTab` from a tab, from a pushed page, and with no tabs underneath, the last two
  with a dirty form under an open picker. The open dive: first row, after a press, after a delete of the first, a middle and
  the last dive, and through a turn both ways, pressed and not. The two-column dive and Stats hold exactly the words the one
  column holds. A structure test over `src/screens` that every scroll view and pinned bar carries the column, so a new screen
  cannot forget it.
- **In a browser**, from an export (`npm run web:export`, `scripts/web/serve.mjs`): 1,920 × 1,080, 1,280 × 800, 1,280 × 660,
  1,024 × 768, 880 and 393 wide, dark and light, English and Czech. The wheel beside the column. Back after leaving a page
  through the rail. A reload on a site's page and on a half-written form. From a form, into its site picker, then the rail:
  it asks; and the same after a reload on the form.
- **On simulators:** an 11″ iPad sideways and upright, turned with a half-written dive and with a picker open; an iPad mini
  sideways; an iPad window at about 950 beside another app, for the window's buttons; a 13″ iPad upright. An iPhone, against
  screenshots from before.
- **The owner:** `ponor.app` after the merge, and an iPad if he has one.

## What DESIGN.md and the canvas get

DESIGN.md: §0.6 the rail, the column, the two-column pages and the cards; §3's *Tablets* line (the Map is a page of its own,
not a map beside the list); §9's line about #143; §10 one entry: a rail of our own in place of the system's bar on an
iPad, which narrows *`NativeTabs`, not a JavaScript tab bar* to phones, and why not the system's sidebar.
After the merge the board moves to page E and strips 15–17 are redrawn as built.

# What a row does, before you press it (#5) — design

Issue #5. The owner approved the canvas board `b5` (page *Work in progress*, strips 1–7) on 2026-12-10 with
picks **B · B · B**; before it was drawn he decided that **› may mean "opens a page"** (the brief's "without a
chevron" came from our own §0.6, not from the visual target). A builder's read of this document then found two
undrawn states; strip 7 drew them and the owner picked **4 A and 5 B** the same day. The issue body records all of it under
*Settled on the design canvas*. This document is what a builder plans from. Where this document makes a call of
its own, it says so (*my call*), and the owner may still correct it.

## Intent

A diver cannot tell, before pressing, which lines in Ponor do anything. §0.1 spends every hue on depth and §0.6
spent the chevron on folding, so about 25 kinds of row that open a page, leave the app or act on the spot look
exactly like the facts around them; DESIGN.md defers to #5 from seven places that each declined to fix one row
alone. This issue gives the app **one rule, applied to every screen at once**: a mark says what a press does,
an act looks like a control, an empty value reads one way, and everything answers the finger.

## Goals

- **One trailing mark, in the row's muted ink, says what a press does** (strip 1):
  - **›** opens another page inside Ponor — the disclosure chevron's own drawn L, turned to point right.
  - **⌄** folds rows open in place — unchanged.
  - **ⓘ** after a label opens an explanation — unchanged (#46).
  - **↗** leaves Ponor — another app, a browser, the device's Settings. Today only sources wear it.
  - On a page you read, **a row with no mark does nothing.**
- **An act on the spot is a bordered pill** (pick 1 B): the app's `outlinePill`, which *+ Add your gear*
  already is. In this issue that is Settings' acts; a row always goes somewhere, a pill always does something.
- **A page that is one list carries no mark** (pick 2 B): every row of it opens its thing.
- **An empty value reads *Not set*** (pick 3 B), muted, everywhere a value is missing — *Nevyplněno* in Czech.
- **Everything pressable draws a pressed state.** Today nothing does.
- **DESIGN.md** updated in the same PR: §0.6's chevron rule becomes the mark table, every passage that deferred
  to #5 is answered, §9 and §10 record it.
- **Tests** for the marks, the pressed state, the empty value, and a guard that keeps the rule true as screens
  are added.

## Non-goals

- **No stored data, sync or server change.** Marks, two faces in Settings, one empty-value word, pressed states.
- **No change of order, height or grouping** on any screen. A row that gains a mark keeps its 48 pt floor and
  its place.
- **Header bar actions** (*Edit*, *Suggest a correction*, *‹ Cancel*, the ⋯ menu, the tab bar) and the
  **primary button** (inverted ink) stay as they are: they are controls already, in the places iOS puts
  controls.
- **The hero's site name** on the dive detail stays words (nothing opens from it, strip 2).
- **New acts or pages.** Nothing gains a press it did not have.
- **The canvas's post-v1 drawings** (filters, buddy tagging, a tablet rail).

## Anti-goals

- **No mark is ever a hue** (§0.1). Marks are drawn in the row's muted ink (`fg-muted`).
- **No mark that lies.** A Site or Centre row on a dive whose place was typed by hand and never published has
  no page to open, so it carries no › (strip 2). A phone or email that is not callable stays a fact with no ↗
  (`platform/openContact.ts` already decides that, §4.1). A mark appears exactly when the press does what it
  says.
- **No second owner of a mark.** One component draws ›, ↗ and ⌄ (§4.1); the ↗ moves out of
  `SourcesSection` into it rather than being drawn twice.
- **No placeholder through the caret.** The 2026-11-14 defect — a right-aligned placeholder that the caret ran
  through (§10, *Site depth*) — must not come back with *Not set*: the word goes the moment the row is focused.
- **No typed glyphs.** Neither bundled font carries ›, ↗ or ⌄ (§0.6); all three stay drawn.

## Picks 4 and 5 (strip 7, 2026-12-10)

- **Pick 4 A — Site and Centre on the form keep › once they hold a place.** › stands 10 pt after the name (its
  first line, when it wraps); the clear ring — and, for a carried place, the return mark before it — stays at
  the trailing edge, the form's one column for them. Empty, the row reads *Not set* ›.
- **Pick 5 B — an act that destroys is a pill with muted words.** *Start over*, *Delete account*, *Delete
  certification*, a gear item's *Delete item* and an extra cylinder's *Remove* become `outlinePill`s whose words
  are `fg-muted` (the border is `border` like every pill). §10's M1d stands: *the app's own control stays muted*,
  now in a pill; the platform's confirmation still carries the danger. An act that does not destroy (*Retire
  item*, *Put back in use*, the exports, *Import dives*, the *+* pills) has words in `fg`.

## Approaches considered

How it is built was handed to me; these are the ways I weighed, and my pick.

1. **One owner per mark, chosen where the press is decided** (*my pick*). A small `RowMark` component draws ›,
   ↗ and ⌄ (the last replacing the bare `disclosureChevron` view where it stands today); one pressed-state
   helper gives every Pressable its fill; one owner says *Not set*. Each **shared row component** that already
   knows what its press does — the detail's `Row` (`opens`), `LinkRow` (`onOpen` → an outside app), Settings'
   rows, `FormGroup`'s header, the place field — draws its own mark from that knowledge, so the mark and the
   press cannot disagree. A guard test keeps new screens honest. Small, local edits; most rows already go
   through a handful of components (*The rows, screen by screen* below).
2. **One `PressableRow` wrapper every row is rebuilt on**, taking `to` (a route → ›) or `out` (an opener → ↗)
   and drawing mark and pressed state itself. The strongest guarantee, but it rewrites the markup of every row
   in the app — detail rows, fact rows, Settings, the form — for no change a diver sees, and each of those rows
   has its own inner layout (two-line Settings rows, gear rows led by a drawing, the region line). A large
   diff against files three parallel sessions touch (§ *Order of work*).
3. **Patch each screen inline.** Rejected: twenty copies of a chevron are §4.1's defining defect, and the next
   screen would draw a twenty-first.

1 gives 2's guarantee where it matters — the components that decide the press draw the mark — without the
rewrite.

## The marks (strip 1)

- **›, the page mark.** The disclosure chevron's own drawing — a 9 × 9 L stroked 2 in `fg-muted`, square ends
  (`disclosureChevron`'s right and bottom borders) — turned −45° so it points right. It stands **10 pt after the
  value** (or after the label, on a row that is only a label: *Account & sync*, *All 14 dives here*), centred
  on the row's first line. On a row whose value wraps it stays at the trailing edge of the first line.
  - **A smaller › for a line, not a row**: the region line under a site's name (mono 11.5) and the *Region*
    pill (14) take the same L at 7 × 11, stroked 1.6, 6 pt after the words (2 inside the pill). *My call* for
    the exact size; the board draws it so.
- **↗, the outside mark.** `SourcesSection`'s drawing as it is — a corner and its diagonal on a 14 grid,
  stroked 1.4 (`sourceRowLink`) — moved into the one component and drawn 10 pt after the value.
- **⌄ / ⌃, the fold mark.** Unchanged in look, rule and rotation; it moves into the same component so the
  three marks have one owner.
- **ⓘ** is untouched: it follows a label, not a row (`InfoGlyph`, `FieldLabel`), and #46 placed it.
- **A mark is drawn, hidden from screen readers** (as ⓘ and ↗ are today). What a row announces already says
  where a press goes — *Open Galebova stijena* (`common.open`), *Call …*, *Write to …* — and those labels stay.
- **The value gives way to the mark**: a long name truncates or wraps before the mark is pushed off the row; the
  mark never overlaps a value and never moves the label.

## Pressed state (strip 1, *Held*)

- **A row on `bg` fills with `surface` while the finger is down** — Pressable's `pressed`, nothing animated.
  The form already fills a focused row with `surface` (`formFieldFocused`), so a pressed row looks like the row
  it is about to become, which is right.
- **A card on `surface`** (*Show on map*, *Fill in what's missing*, the account offer) **fills with `border`**.
- **A bordered pill fills with `surface`.**
- **An inverted control** — the primary button, a chosen chip or tile — and **a bare glyph** (×, ⋯, the ring,
  the map's controls) **dim to 0.7 opacity** while held. *My call*: the board drew rows, cards and pills only,
  and a fill on an inverted control would read as it un-choosing itself.
- **Every Pressable gets one**, list rows and chips included — the rule is "everything answers the finger".
  One helper owns the mapping from ground to fill (§4.1); no Pressable writes its own colour.
- **No new colour token.** The fills are `surface` and `border`, already in §0.2; the style names are new
  (`pressedRow`, `pressedCard`, `pressedPill`, `pressedDim` — names left to the builder).

## Acts are bordered pills (pick 1 B, strip 4)

Settings' acts leave the row grammar for `outlinePill` — 36 tall, radius 18, 1 pt `border`, Archivo Medium
13.5 in `fg` (in `fg-muted` for an act that destroys, pick 5 B), inside a 48 pt box — with 8 pt between pills, wrapping, at the content inset, and **no hairline
above** (a pill row is not a row):

| Section | Today (row) | Now (pill) |
|---|---|---|
| Certifications | *Add a certification* | ***+ Add a certification*** |
| My gear | *Add an item* | ***+ Add an item*** (above *Retired · n*, which stays a fold row) |
| Data export | *Export as CSV* · *Export as JSON* (two rows) | the two pills side by side; the busy word *Preparing…* follows the pressed pill |
| Data import | *Import dives* | ***Import dives*** |
| Delete | *Start over* · *Delete account* (muted medium 14) | the two pills side by side, **words muted** (pick 5 B) — each still opens its confirmation (`confirmDestructive`), so nothing about how safe they are changes |

- ***+ Add a certification*** and ***+ Add an item*** open the new item's page, as *+ Add your gear* on the
  form already does: a *+* pill means "make one", wherever the making happens, and carries no ›.
- The *+* is part of the pill's words, as *+ Add your gear* already is; the pill announces the words **without**
  the plus (*Add a certification*) — *my call*, so a screen reader does not say "plus".
- A pill disabled while its work runs (an export, an import, a deletion) keeps today's rule — the others are
  refused while one runs — and reads at `fg-muted` with its border.
- Elsewhere in the app an act is already a control (the primary button, `outlinePill`, `actionPill`, chips) and
  stays as it is. **The acts still drawn as rows outside Settings** become `outlinePill`s the same way: a gear
  item's ***Put back in use***, ***Retire item*** and ***Delete item*** (`GearItemScreen`'s `ActionRow`), each
  keeping its note under it as a caption (*my call* — the board drew Settings only, and the rule says an act is
  a pill); and, by pick 5 B, ***Delete certification*** (`CertificationScreen.tsx:370`, `certificationDelete`) and
  an extra cylinder's ***Remove*** (`DiveFormGas.tsx:845`, `formCylinderRemove`), with muted words.
- **A pill that opens a page or leaves Ponor says so inside it**, with the small mark after its words: the
  *Region* pill (›, drawn on the board), and — *my call* — the map's ***All sites***, ***All centres*** and
  ***Site page*** (›) and ***Directions*** (↗). A pill that acts on the spot carries none.

## A list carries no mark (pick 2 B, strip 5)

A page that **is one list of things** opens the thing on every row, and says so by being one: the Dives tab,
the Sites and Centres directories, the regions, a site's dives, search results, and the place picker's rows
(which pick and close). Their rows get the pressed state and **no mark**. › is spent on a row that opens a page
**among rows that do not** — a Settings certification, a gear item, *Account & sync*, a detail row.

The *Region* pill in the Sites directory opens the region list, so it gets the small › inside it (both picks
drew it). With a region chosen, the inverted pill's name half gets it too, before its ×.

## An empty value reads *Not set* (pick 3 B, strip 6)

One word, `form.notSet` — *Not set* / *Nevyplněno* — in the value slot, `fg-muted`, Archivo 15, wherever a
value is missing and the row takes one. **One owner**: `FormField` draws it for every typed row — about fifty
go through it — `DateTimeField` already does, and the form's `PlaceField` takes it instead of *Choose a site*; a
prop lets the sign-in page opt out.

- **A number row** (depth, duration, temperatures, weights, O₂ and He, a cylinder's own size, the new site's depth
  and altitude…): *Not set*
  instead of the bare unit while it is empty **and not focused**. Focused, the word goes and the caret stands
  with the unit beside it, as today; with a value, the value and its unit, as today. **The word is not the
  TextInput's placeholder** — that is the 2026-11-14 defect, a right-aligned placeholder the caret ran through.
  It is a muted `Text` drawn in the value's place while the row is empty and unfocused (*my call* on how; the
  rule is that the caret never meets it).
- **A text row** (buddy, guide, instructor, course, title, a new place's names): *Not set* instead of nothing,
  the same way — gone on focus.
- **A multi-line block** (notes, a place's description): *Not set* on its first line instead of nothing, or of
  *optional* on the new site/centre page.
- **A picker row** (*Time in*, and every `DateTimeField` that may be empty): *Not set*, as today.
- ***Site* and *Centre* on the form**: *Not set* with **›** — they open the place picker, a page — instead of
  *Choose a site* / *Choose a centre*; holding a place they keep the › (pick 4 A). The picker page keeps its title *Choose a site* / *Choose a centre*.
- **The new site/centre page**: *Not set* where it says *optional* (ten fields) and where a figure shows its
  bare unit (*Site depth*, *Altitude*). Its *Country* keeps *—*: it is worked out from the position and nobody
  sets it, so *Not set* would invite a press that does nothing (*my call*).
- **A certification's page**: *Not set* where *Agency*, *Course* and *Card number* show example values today
  (*PADI*, *Rescue Diver*, *1234567* — the inventory found they read like real data). *Expires* keeps
  *Doesn't expire* (null means that today; telling it from "not entered" is not this issue's).
- **A gear item's page**: *Not set* in an empty *Name*.
- **A value the diver threw away** (carry-over, §2.1): the third state stays, and reads ***Not set · cleared***
  (*Nevyplněno · vymazáno*) in muted mono — the same word for empty, and the tag that says it was emptied on
  purpose. *My call*; the board did not draw it.
- **The cylinder row and an extra cylinder's head** (`DiveFormGas.tsx:551`, `:726`) read *Not set* when no size
  was given (`sizeBasis` null and no size), and keep *Not specified* only when the diver chose it
  (`sizeBasis: 'not_specified'`) — today both read *Not specified*; the detail already tells them apart
  (`DiveDetailScreen.tsx:902`). *My call*, from pick 3 (strip 7's note).
- **Not an empty value, so unchanged:** *Not specified* on a cylinder when the diver chose it (#44), *0* in *Dives before Ponor* (a number), a chip group with nothing chosen (the
  chips are the value's slot), and an assumed cylinder's *≈*.
- **Slots that are drawn as a place to type stay empty**: the two pressure slots (62 pt boxes, `→`, the unit) —
  the box already says "nothing yet", and *Not set* does not fit it (*my call*). The rating's five outlined dots
  likewise.
- **Not a logbook value, so blank as today:** the sign-in page's *Email*, *Password* and *New password* — a
  credentials form reads like every other one — and the search fields, which keep their *Search…* hints
  (*my call*).

## The rows, screen by screen

From a read-only inventory of every Pressable in `src/` (268 of them, 2026-12-10; kept outside the repo with the
board's generator). File:line is the Pressable. **No Pressable draws a pressed state today**, so every one of
them gains one (*Pressed state*, above) except scrims and the map's own marks and surface, which have their own
selected look.

**Gain ›** (opens a page among rows that do not):

| Screen | Row | Where | Through |
|---|---|---|---|
| Dive detail | *Site*, *Centre* (only with an id) | `DiveDetailScreen.tsx:329` | the local `Row`'s `opens` |
| Dive detail | *Show on map* | `MapCard.tsx:44` | `MapCard` (also on site and centre pages) |
| Dive detail | *Fill in what's missing* | `FillInCard.tsx:42` | `FillInCard` |
| Site page | region line (only with a region; the small ›) | `DiveSiteScreen.tsx:534` | |
| Site page | *All N dives here* | `DiveSiteScreen.tsx:668` | |
| New site/centre | *Choose on map* / *Pinned on map* card row | `NewPlaceScreen.tsx:1379` (`PositionRow`) | |
| New site/centre | each near match, *Did you mean …?* (PR #35's line, "Drop it." — now answered for every such row) | `NewPlaceScreen.tsx:1247` | |
| Settings | each certification | `SettingsScreen.tsx:310` (`CertificationRow`) | |
| Settings | each gear item, live and retired | `SettingsScreen.tsx:357` (`GearRow`) | |
| Settings | *Account & sync* | `SettingsScreen.tsx:1208` | |
| The form | *Site*, *Centre* (they open the place picker), empty or holding a place (pick 4 A) | `DiveFormScreen.tsx:1363` (`PlaceField`) | |
| Sites directory | the *Region* pill, and the chosen region's name half (small ›, inside) | `DiveSitesScreen.tsx:238`, `:256` | `RegionPill` |
| Map | *All sites*, *All centres*, *Site page* pills (small ›, inside) | `MapScreen.tsx:343` (`MapPill`, a per-call kind) | |

**Gain ↗** (leaves Ponor):

| Screen | Row | Where |
|---|---|---|
| Centre page | *Address* (maps), *Phone* (dialler), *Email* (mail), *Website* (browser) — only when `openContact` / `isOpenableWebsite` says it can open; otherwise the row is a `FactRow` with no mark, as today | `DiveCenterScreen.tsx:547` (`LinkRow`) |
| Settings | *Location access* (the device's Settings) | `SettingsScreen.tsx:1059` |
| Map | *Directions* pill (small ↗, inside) | `MapScreen.tsx:343` |
| Site page | sources — unchanged, their ↗ moves into the shared component | `site/SourcesSection.tsx:63` |

**Keep or gain ⌄** (folds in place): every `FormGroup` header (`FormGroup.tsx:106`), the cylinder row and each
extra cylinder's head (`DiveFormGas.tsx:675`, `:782`), *Retired · n* (`SettingsScreen.tsx:1173`), *Public
version* (`OwnVersionLine.tsx:101`) — all drawn by the shared component instead of the bare style. **Gains ⌄:**
the Fill in page's *Full form* row (`DiveFormScreen.tsx:3623`), which reveals the rest of the form in place
(*my call*).

**Become `outlinePill`s** (acts): Settings' seven (*Acts are bordered pills*), a gear item's three
(`GearItemScreen.tsx:256`, `:264`, `:279`), *Delete certification* (`CertificationScreen.tsx:370`) and an extra
cylinder's *Remove* (`DiveFormGas.tsx:845`) — the destroying ones with muted words (pick 5 B).

**Stay as they are, with only the pressed state:**
- **Lists** (pick 2 B): dive rows everywhere (`DiveRow.tsx:234` — Dives, search, a site's and a centre's dives,
  the map's sheet), the Sites and Centres directories' rows (`DiveSitesScreen.tsx:314`,
  `DiveCentersScreen.tsx:189`), the regions (`RegionsScreen.tsx:113`), the place picker's rows
  (`PlacePickerScreen.tsx:680`, `:514`, `:528` — they keep their ✓, figure, *—* and + as they are).
- **Rows that open a picker over themselves**: date and time (`DateTimeField.tsx:177`), the profile page's
  pairing row (`AddProfileGas.tsx:413`) — §0.6's existing rule, kept.
- **Form rows that take a typed value** (`FormField.tsx:466`), chips and tiles (`ChoiceGrid.tsx:104`), the
  dashed *Add item* tile and *+* pills already on the form (they already look like controls).
- **Controls that already are controls**: header words (*Edit*, *Suggest a correction*, `‹` back and cancel,
  ⋯), the primary button, the account offer's button, *Reorder* / *Done*, the reorder arrows, ×, ⓘ, capsule
  glyphs, the *Near me* / *Map* toggles, *Use current position* (an act, already a card), *Use the GPS
  altitude*, *Use the public version* (a text control under its field), map cards' *Use this site* /
  *Close*.
- **Sheets** (the ⋯ menu, confirm, layers, pairing, explanations): a sheet is a menu of acts; its rows keep
  their glyphs and get the pressed state.
- **The detail's computed rows** keep #46's ⓘ after the label.

**Found along the way, not this issue's** (to propose as issues, not to widen this PR):
- Picking *No centre* stores an empty centre, so a deliberate "dived without one" reads exactly like one never
  set — *Choose a centre* today, *Not set* after this.
- A certification's *Expires* stores null for both "doesn't expire" and "not entered".

## Words

| Key | English | Czech |
|---|---|---|
| `settings.addCertification` | *Add a certification* → **+ Add a certification** | *Přidat certifikaci* → **+ Přidat certifikaci** |
| `settings.addGear` | *Add an item* → **+ Add an item** | *Přidat kus výbavy* → **+ Přidat kus výbavy** |
| `settings.destructiveNote` | *…the two rows above hand you a copy…* → *…the two **buttons** above hand you a copy…* | *…dva řádky nad tímto…* → *…dvě **tlačítka** nad tímto…* |
| `field.cleared` | *— cleared* → ***Not set · cleared*** (`field.clearedSpoken` stays *cleared*) | *— vymazáno* → ***Nevyplněno · vymazáno*** |
| `form.chooseSite`, `form.chooseCentre` | no longer the form row's empty value; kept only if the picker's title reads them (the builder checks, and drops what nothing reads) | |
| `newPlace.optional` | no longer read on the form; dropped if nothing else reads it | |

The two Settings labels keep a plus-less form for what a screen reader hears (a second key or a stripped
string — the builder's choice). Every other word on this board is already in the app.

## Accessibility

- Marks are hidden from screen readers; the rows' labels already say where a press goes, and keep saying it.
- A row that gains a mark gains no role it lacked: a page row stays `button` (as the detail's rows are today), an
  outside row stays `link` (as `LinkRow` is).
- An act that becomes a pill keeps its `button` role and its disabled state while its work runs.
- *Not set* is read as the row's value (*Max depth, Not set*) — not silence, which an empty field gives today.

## Tests

- **`RowMark`**: each kind draws its own drawing in `fg-muted`, hidden from accessibility, at the sizes above.
- **The pressed helper**: each ground maps to its fill; a Pressable that uses it changes fill only while
  pressed.
- **Every row the inventory lists** gets a test at its own screen's level that it draws the mark it should
  — and, as important, that the rows which must not (a hand-typed site, an uncallable phone, a list row, a
  fact) draw none.
- **The empty value**: a number row empty and unfocused reads *Not set* and no unit; focused, the unit and no
  *Not set*; with a value, value and unit. The same for a text row, a multi-line block, the place field
  (*Not set* + ›) and a cleared carried value (*Not set · cleared*).
- **Settings**: the acts render as pills with their roles and disabled states, the two that destroy with muted
  words; the delete caption's new words. The same for *Delete certification*, *Delete item* and *Remove*.
- **The place field**: › empty, picked and carried, with the ring (and return mark) after it.
- **A guard** that keeps the rule true as screens are added — a source-reading check in the manner of the
  `*Parity.test.ts` files: every `router.push` and every outside opener (`openWebsite`, `openContact`,
  `mapsSearchUrl`, `Linking.openSettings`) reached from a Pressable sits in a file whose row draws `RowMark`,
  or is on a short, commented allowlist (list rows, header actions, the primary button, the tab bar). The
  builder may find a sharper form; the point is that the next screen cannot forget.
- **The iPhone simulator**, dark and light, English and Czech: the dive detail, a centre's and a site's page,
  Settings (top and foot, an export held), the Sites directory, and the dive form empty and being typed into —
  the board's frames, side by side with the build.

## DESIGN.md

- **§0.6 — the chevron paragraph becomes the mark table.** "The chevron marks in-place disclosure … and nothing
  else" and its rider "the mark is never spent on navigation" go; in their place the rule: › a page, ⌄ a fold,
  ⓘ an explanation, ↗ outside Ponor, a pill an act, no mark nothing — on a page you read — and the form's own
  grammar (every row takes a value; an empty one reads *Not set*). The cylinder row's and *Retired · n*'s ⌄
  stay as stated.
- **§0.6, the empty value.** The 2026-11-14 rule (*a figure's unit stays on its row while empty, and that row
  has no placeholder*) and *"A row whose value is taken rather than typed shows a call to action"* (*Choose a
  site*) are replaced by *Not set*, with why: the owner's pick 3 B, one word for one state.
- **§0.6, pressed state**: new paragraph, the fills above.
- **Every passage that deferred to #5 is answered in place** — §0.6's lines on the centre's contact rows
  ("No mark says so"), the paired Site/Centre row ("Nothing on the screen yet says which rows open a page"),
  the pairing row ("How a pressable row shows itself stays #5's"), #46's "This answers #5 for these rows only";
  §10's uniform-height entry and PR #35's "Drop it." (history stays; a line says what #5 settled), and the
  centre-contact entry. The builder finds each by searching `#5`.
- **§3 / §2**: Settings' description of its acts as rows (§3, *My gear*, *data export*, the delete section).
- **§10, M1d** (*the app's own control stays muted*): a line that it now holds inside a pill (pick 5 B), and
  the controls it covers.
- **§9**: the *What a pressable row may say about itself* shelf entry is closed, and #5 leaves *Still after v1*.
- **§10**: one decision entry — the owner's call (› may mean a page), the three picks, and what they replace.
- **CLAUDE.md**: nothing changes (it names no rule this touches).

## Order of work, and collisions

- **Shared pieces first**: `RowMark`, the pressed helper, the *Not set* owner — then screen by screen, each
  with its tests: dive detail → site and centre pages → Settings → directories and lists → the form and the new
  place page → the guard → DESIGN.md.
- **Parallel sessions collide on `src/theme/styles.ts`, the i18n files and DESIGN.md §10** (CLAUDE.md). #57
  (moderation) is built and waiting to be pushed and touches Settings and the site/centre pages; #4 (Stats) is
  on the board. Rebase on `main` before opening the PR; expect conflicts in Settings and `styles.ts`, and
  re-check that rows #57 adds (*Report this site*, Settings' *Contact us*) follow the rule — *Report* opens a
  page (›), *Contact us* opens mail (↗).
- **Version**: §10 lists #5 after v1. The owner started it on 2026-12-10 while v1's remaining work waits on
  him; when it merges, and whether before the release, is his call at merge time.

## Left to the builder

- Style names, the helper's shape, and whether `RowMark` takes a `kind` or there are three components.
- How *Not set* is drawn in a number row without becoming a placeholder (an overlay `Text`, or swapping the
  input's visible text while unfocused) — so long as the caret never meets it.
- The guard's exact form.
- Any Pressable the tables above do not name: decide by the rule — what does the press do? — and list each in
  the PR's description.

## After the merge

- The board `b5` moves from Work in progress to **page F · Foundations** (a rule over every screen, as #6's icon
  categories did), marked settled with an *As built* note.
- The owner pastes nothing: no server change.
- A TestFlight build is the owner's call.

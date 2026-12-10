# What a row does, before you press it (#5) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every pressable thing in Ponor says what a press does — › a page, ↗ outside Ponor, ⌄ a fold, a bordered pill an act — an empty value reads *Not set*, and everything draws a pressed state.

**Architecture:** Three shared owners — `RowMark` (the drawn ›, ↗, ⌄), `pressedStyle` (the held fill per ground) and `OutlinePill` (an act) — plus `FormField`'s empty word. Each shared row component that already decides what its press does draws its own mark from that decision; screens then adopt them one area at a time; two source-reading guards keep the rule true. No data, sync or server change.

**Tech Stack:** Expo / React Native / TypeScript, `react-native-svg`, `StyleSheet` from `makeStyles(scheme)` (src/theme/styles.ts), i18next (src/i18n/en.ts, cs.ts), Jest + @testing-library/react-native.

**Spec:** `docs/superpowers/specs/2026-12-10-pressable-rows-design.md` (approved 2026-12-10; picks 1 B, 2 B, 3 B, 4 A, 5 B). Read it first; this plan argues from it.

## Global Constraints

- Colour is depth and nothing else (DESIGN.md §0.1): every mark and every fill comes from `makeStyles(scheme)` / `themeFor(scheme)` tokens — `fgMuted` for marks, `surface` and `border` for fills. No colour literal anywhere (`src/testing/unexpectedGraphics.ts` fails a test on one).
- Marks are drawn, never typed (neither Archivo nor IBM Plex Mono carries ›, ↗ or ⌄).
- Marks are hidden from screen readers (`accessibilityElementsHidden` + `importantForAccessibility="no-hide-descendants"`); rows keep announcing what they announce today.
- › geometry: `disclosureChevron`'s L (9 × 9, right and bottom borders 2, `fgMuted`) rotated −45°, 10 pt after the value. Line size (region line, inside pills): 7 × 11 drawn at stroke 1.6, 6 pt after the words (2 inside a pill).
- ↗ geometry: path `M5 2.5 H11.5 V9 M11.5 2.5 L3 11` on a 14 grid, stroke 1.4, round caps and joins, `fgMuted`, 10 pt after the value.
- Pressed fills: a row on `bg` → `surface`; a card on `surface` → `border`; a bordered pill → `surface`; an inverted control or a bare glyph → opacity 0.7.
- Acts: `outlinePill` (36 tall, radius 18, 1 pt `border`, Archivo Medium 13.5, inside a 48 pt box), 8 pt apart, wrapping, at the 16 pt content inset, no hairline above. Words in `fg`; in `fgMuted` for an act that destroys (pick 5 B).
- Empty value: `t('form.notSet')` — *Not set* / *Nevyplněno*, Archivo 15, `fgMuted`. Never a TextInput placeholder on a number row (the caret must never meet it).
- English and Czech for every word; repo text (commits, DESIGN.md, PR) in English; nothing in commits or the PR links the canvas.
- CI's checks, all green before the PR: `npm run typecheck`, `npm run lint`, `npm test -- --ci`.

## Review Focus

1. **A row whose press does nothing must not gain a mark** — a dive whose site was typed by hand (no `siteId`), a centre phone `openContact` refuses, a website `isOpenableWebsite` refuses. Expect no mark; tests in Tasks 3 and 4.
2. **Czech lengths** — *Nevyplněno*, *Exportovat jako JSON*, *Účet a synchronizace* with a mark: the value wraps or the pills wrap; the mark is never pushed off or overlapping. Tests in Tasks 5 and 7 render Czech.
3. **Focus and typing on an empty number row** — pressing the row focuses the input, *Not set* disappears, the caret sits by the unit, typing shows digits + unit, blurring empty brings *Not set* back. Test in Task 7.
4. **Disabled acts** — while an export, import or deletion runs, the pills are disabled, read muted, and the pressed fill does not show. Test in Task 5.
5. **A carried place on the form** — › after the name, then the return mark, then the ring; clearing it reads *Not set · cleared* with › still there. Test in Task 8.

---

### Task 1: The shared owners — `RowMark`, `pressedStyle`, `OutlinePill`

**Files:**
- Create: `src/components/RowMark.tsx`, `src/components/RowMark.test.tsx`
- Create: `src/theme/pressed.ts`, `src/theme/pressed.test.ts`
- Create: `src/components/OutlinePill.tsx`, `src/components/OutlinePill.test.tsx`
- Modify: `src/theme/styles.ts` (new styles beside `disclosureChevron` ~4723 and the `outlinePill*` consts ~913)
- Modify: `src/components/site/SourcesSection.tsx` (drop the file-private `OutsideGlyph`; use `RowMark kind="out"`)

**Interfaces:**
- Produces:
  - `export type RowMarkKind = 'page' | 'out' | 'fold'`
  - `export function RowMark(props: { kind: RowMarkKind; scheme: ColorScheme; open?: boolean; size?: 'row' | 'line' }): React.JSX.Element` — testIDs `row-mark-page`, `row-mark-out`, `row-mark-fold`. `fold` draws exactly `[styles.disclosureChevron, open && styles.disclosureChevronExpanded]` (existing tests find folds by that style; keep it).
  - `export type PressGround = 'row' | 'card' | 'pill' | 'dim'`
  - `export function pressedStyle(styles: Styles, ground: PressGround, base?: StyleProp<ViewStyle>): (state: PressableStateCallbackType) => StyleProp<ViewStyle>` — returns `[base, state.pressed && styles.pressedRow|pressedCard|pressedPill|pressedDim]`.
  - `export function OutlinePill(props: { label: string; announce?: string; onPress: () => void; scheme: ColorScheme; destroys?: boolean; disabled?: boolean; mark?: 'page' | 'out' }): React.JSX.Element` — the 48 box, the pill filling `surface` while pressed (unless disabled), label `fg` or `fgMuted` (destroys or disabled), a line-size `RowMark` after the words when `mark` is set; role `button`, `accessibilityLabel={announce ?? label}`, `accessibilityState={{ disabled }}`.
  - `export function PillRow(props: { children: React.ReactNode; scheme: ColorScheme }): React.JSX.Element` — the wrapping row at the content inset.
  - New styles: `pageMark`, `pageMarkLine`, `outsideMark` (width/height 14 + margin), `outsideMarkLine`, `pressedRow`, `pressedCard`, `pressedPill`, `pressedDim`, `pillRow`, `outlinePillLabelQuiet`, `outlinePillBoxed` (box + pill + label as named styles if not already exported).

- [ ] **Step 1: Write the failing tests**

`RowMark.test.tsx`:
- `it('draws › as the disclosure L turned to point right, in fgMuted, hidden from screen readers')` — render `kind="page"`; `getByTestId('row-mark-page')` style flattens to `borderRightWidth: 2`, `borderBottomWidth: 2`, `width: 9`, `height: 9`, `borderRightColor: themeFor('dark').fgMuted`, a `transform` containing `rotate: '-45deg'`; `accessibilityElementsHidden: true`.
- `it('draws the line-size › smaller')` — `size="line"` → width ≤ 7, border width 1.6.
- `it('draws ↗ with the sources’ path at 14 pt')` — `kind="out"` → an SVG `Path` with `d="M5 2.5 H11.5 V9 M11.5 2.5 L3 11"`, `strokeWidth 1.4`, stroke `fgMuted`, Svg width 14.
- `it('draws ⌄ with disclosureChevron, and turns it when open')` — `kind="fold"` style includes `styles.disclosureChevron`; with `open` also `styles.disclosureChevronExpanded`.
- `it('paints nothing outside the palette')` — `unexpectedGraphics` over a render of all three kinds in both schemes returns none.

`pressed.test.ts`:
- `it.each(['row','card','pill','dim'])` — `pressedStyle(styles, ground, base)({ pressed: false, hovered: false })` flattens to `base` alone; `{ pressed: true }` adds `pressedRow` → `backgroundColor: themeFor('dark').surface`, `pressedCard` → `border`, `pressedPill` → `surface`, `pressedDim` → `opacity: 0.7`.

`OutlinePill.test.tsx`:
- `it('is a 48 pt button holding a 36 pt bordered pill')`, `it('mutes its words when it destroys')` (label colour `fgMuted`), `it('mutes and refuses while disabled')` (`onPress` not called, `accessibilityState.disabled`), `it('announces announce, not the label with its plus')` (`label="+ Add a certification"`, `announce="Add a certification"` → `getByRole('button', { name: 'Add a certification' })`), `it('carries a line-size › when it opens a page')`.

- [ ] **Step 2: Run them to see them fail**

Run: `npx jest src/components/RowMark.test.tsx src/theme/pressed.test.ts src/components/OutlinePill.test.tsx`
Expected: FAIL — modules not found.

- [ ] **Step 3: Implement the three modules and their styles**

`RowMark` renders a `View` (page, fold) or a `react-native-svg` `Svg` (out); `makeStyles(scheme)` inside, as `InfoMark` does. Move `OUTSIDE_PATH` / stroke from `SourcesSection.tsx` into `RowMark.tsx` and make `SourcesSection` render `<RowMark kind="out" scheme={…} />` where `OutsideGlyph` stood; the source row keeps its own spacing (its row gap), so the drawing and its place in the row do not move.

- [ ] **Step 4: Run them to see them pass, and the sources' own tests**

Run: `npx jest src/components/RowMark.test.tsx src/theme/pressed.test.ts src/components/OutlinePill.test.tsx src/components/site src/screens/DiveSiteScreen.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/RowMark.tsx src/components/RowMark.test.tsx src/theme/pressed.ts src/theme/pressed.test.ts src/components/OutlinePill.tsx src/components/OutlinePill.test.tsx src/theme/styles.ts src/components/site/SourcesSection.tsx
git commit -m "Row marks, pressed fills and the act pill: one owner each (#5)"
```

---

### Task 2: Folds draw through `RowMark`

**Files:**
- Modify: `src/components/FormGroup.tsx:106`, `src/components/place/OwnVersionLine.tsx:101`, `src/screens/DiveFormGas.tsx:675` and `:782`, `src/screens/SettingsScreen.tsx:1173`
- Modify: `src/screens/DiveFormScreen.tsx:3623` (the Fill in page's *Full form* row gains ⌄, closed)
- Test: `src/components/FormGroup.test.tsx`, `src/components/place/OwnVersionLine.test.tsx`, `src/screens/DiveFormScreen.fill.test.tsx`

**Interfaces:**
- Consumes: `RowMark` (Task 1), `pressedStyle`.

- [ ] **Step 1: Write the failing test** — in `DiveFormScreen.fill.test.tsx`: `it('marks Full form as a fold')` → the *Full form* row contains `getByTestId('row-mark-fold')`. In `FormGroup.test.tsx`: `it('turns the header’s fold mark when open, through RowMark')` → `row-mark-fold` present; existing `disclosureChevron` assertions keep passing.
- [ ] **Step 2: Run** `npx jest src/components/FormGroup.test.tsx src/screens/DiveFormScreen.fill.test.tsx` — Expected: the new tests FAIL.
- [ ] **Step 3: Replace each bare `<View style={[styles.disclosureChevron, …]} />` with `<RowMark kind="fold" open={…} scheme={scheme} />`; add the fold mark to *Full form*. Give each of these Pressables `pressedStyle(styles, 'row', <its style>)`.**
- [ ] **Step 4: Run** `npx jest src/components src/screens/DiveFormScreen.fill.test.tsx src/screens/SettingsScreen.test.tsx src/screens/DiveFormScreen.test.tsx` — Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "Folds draw their chevron through RowMark; Full form is a fold (#5)"`

---

### Task 3: The dive detail

**Files:**
- Modify: `src/screens/DiveDetailScreen.tsx` (`Row` ~282–338, `ExplainedRow` ~355, its other Pressables), `src/components/MapCard.tsx`, `src/components/FillInCard.tsx`
- Test: `src/screens/DiveDetailScreen.test.tsx`, `src/components/MapCard` / `FillInCard` tests if present (else in the detail test)

**Interfaces:**
- Consumes: `RowMark`, `pressedStyle` (Task 1).

- [ ] **Step 1: Write the failing tests** (`DiveDetailScreen.test.tsx`):
  - `it('ends a paired Site row and Centre row in ›')` — dive with `siteId` and `centerId` → the `Open <name>` buttons each contain `row-mark-page`.
  - `it('gives a hand-typed site no ›')` — `siteName` set, `siteId` null → the Site row has no `row-mark-page` and is not a button.
  - `it('ends Show on map and Fill in what’s missing in ›')`.
  - `it('leaves facts and computed rows unmarked')` — *Salinity*, *Max depth*, *Gas used* have no `row-mark-*` (Gas used keeps its ⓘ).
  - `it('fills a held row with surface')` — the Site Pressable's `style({ pressed: true })` flattens to `backgroundColor: themeFor('dark').surface`; the map card's to `border`.
- [ ] **Step 2: Run** `npx jest src/screens/DiveDetailScreen.test.tsx` — Expected: the new tests FAIL.
- [ ] **Step 3: Implement** — `Row` with `opens` renders `<RowMark kind="page" scheme={scheme} />` after the value wrap (pass `scheme` in, or read it from `styles`' caller); `MapCard` and `FillInCard` end in `RowMark kind="page"`; every Pressable on the screen takes `pressedStyle` (rows `row`, cards `card`, header words and ⋯ `dim`, sheet rows `row`).
- [ ] **Step 4: Run** `npx jest src/screens/DiveDetailScreen.test.tsx src/components` — Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "Dive detail: Site, Centre and the cards say they open a page (#5)"`

---

### Task 4: A site's and a centre's page

**Files:**
- Modify: `src/screens/DiveSiteScreen.tsx` (region line ~534, *All N dives here* ~668, back/top words), `src/screens/DiveCenterScreen.tsx` (`LinkRow` ~527–556), `src/components/place/*` Pressables (pressed only)
- Test: `src/screens/DiveSiteScreen.test.tsx`, `src/screens/DiveCenterScreen.test.tsx`

**Interfaces:**
- Consumes: `RowMark`, `pressedStyle`.

- [ ] **Step 1: Write the failing tests**
  - Centre: `it('ends Address, Phone, Email and Website in ↗')` — each `link` role row contains `row-mark-out`; `it('gives a phone it cannot call no ↗')` — phone `ask at the bar` → a fact row with no `row-mark-*`; `it('leaves Opening hours unmarked')`.
  - Site: `it('ends the region line in a line-size › when it has a region')` and `it('leaves a region line without a region unmarked')`; `it('ends All N dives here in ›')`; `it('leaves the site’s own dive rows unmarked')` (a list, pick 2 B).
- [ ] **Step 2: Run** `npx jest src/screens/DiveSiteScreen.test.tsx src/screens/DiveCenterScreen.test.tsx` — Expected: the new tests FAIL.
- [ ] **Step 3: Implement** — `LinkRow` (the `onOpen !== null` branch only) ends in `RowMark kind="out"`; the region line's `Pressable` branch ends in `RowMark kind="page" size="line"`; *All N dives here* ends in `RowMark kind="page"`; pressed fills on every Pressable of both screens and the `place/` components (`PlaceTopWord` `dim`, `PlaceStateCard` button `pill`, `OwnVersionLine` rows `row`).
- [ ] **Step 4: Run** `npx jest src/screens/DiveSiteScreen.test.tsx src/screens/DiveCenterScreen.test.tsx src/components/place` — Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "Place pages: › stays in Ponor, ↗ leaves it (#5)"`

---

### Task 5: Settings

**Files:**
- Modify: `src/screens/SettingsScreen.tsx` (Location ~1059, `CertificationRow` ~296–330, `GearRow` ~343–370, Account ~1208, the add rows ~1115/1147, export ~1244, import ~1297, delete ~1355–1390)
- Modify: `src/i18n/en.ts`, `src/i18n/cs.ts` (`settings.addCertification`, `settings.addGear` gain `+ `; new `settings.addCertificationSpoken`, `settings.addGearSpoken` with the plus-less words; `settings.destructiveNote` rows → buttons)
- Test: `src/screens/SettingsScreen.test.tsx`

**Interfaces:**
- Consumes: `RowMark`, `pressedStyle`, `OutlinePill`, `PillRow` (Task 1).

- [ ] **Step 1: Write the failing tests**
  - `it('ends Location access in ↗')`; `it('ends each certification, each gear item (live and retired) and Account & sync in ›')`.
  - `it('draws the acts as pills')` — `+ Add a certification`, `+ Add an item`, `Export as CSV`, `Export as JSON`, `Import dives`, `Start over`, `Delete account` are each an `OutlinePill` (button inside a 48 box, pill with 1 pt `border`); none of them carries a `row-mark-*`.
  - `it('announces the add pills without the plus')` — `getByRole('button', { name: 'Add a certification' })`, `{ name: 'Add an item' }`.
  - `it('mutes the words of the two that destroy')` — *Start over* and *Delete account* labels `fgMuted`; *Export as CSV* `fg`.
  - `it('refuses the other acts while one runs')` — start an export (held promise) → every act pill `accessibilityState.disabled` and muted; *Preparing…* stands after the pressed one.
  - `it('says buttons in the delete caption')` — en `…the two buttons above hand you a copy…`; cs `…dvě tlačítka nad tímto…`.
  - `it('wraps the Czech export pills rather than clipping them')` — cs render; both export pills present in one `PillRow` with `flexWrap: 'wrap'`.
- [ ] **Step 2: Run** `npx jest src/screens/SettingsScreen.test.tsx` — Expected: the new tests FAIL.
- [ ] **Step 3: Implement** — rows gain their marks; the seven acts become `OutlinePill`s in `PillRow`s (export: two in one row; delete: two in one row, `destroys`); the add pills pass `announce={t('settings.addCertificationSpoken')}`; words in both languages; pressed fills on the screen's own Pressables (the units and language chips go through `ChoiceGrid`, which Task 9 covers).
- [ ] **Step 4: Run** `npx jest src/screens/SettingsScreen.test.tsx src/i18n` — Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "Settings: rows go somewhere, pills do something (#5)"`

---

### Task 6: A gear item's and a certification's page

**Files:**
- Modify: `src/screens/GearItemScreen.tsx` (`ActionRow` ~318–340 → `OutlinePill` + its note as a caption under it), `src/screens/CertificationScreen.tsx` (delete ~362–380 → `OutlinePill destroys`; drop the example placeholders `certification.agencyPlaceholder`, `coursePlaceholder`, `cardNumberPlaceholder` from the three fields so they take the empty word from Task 7)
- Modify: `src/i18n/en.ts`, `cs.ts` (remove the three placeholder keys if nothing else reads them)
- Test: `src/screens/GearItemScreen.test.tsx`, `src/screens/CertificationScreen.test.tsx`

**Interfaces:**
- Consumes: `OutlinePill`, `PillRow` (Task 1).

- [ ] **Step 1: Write the failing tests** — `it('draws Retire item, Put back in use and Delete item as pills, Delete muted')`; `it('keeps each act’s note under it')`; `it('draws Delete certification as a pill with muted words')`; `it('shows no example values in an empty certification')` — no `PADI` / `Rescue Diver` / `1234567` text on a new certification.
- [ ] **Step 2: Run** `npx jest src/screens/GearItemScreen.test.tsx src/screens/CertificationScreen.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement** as above; pressed fills on the remaining Pressables of both screens.
- [ ] **Step 4: Run** the same — Expected: PASS (the empty-word assertion for these fields lands with Task 7; here assert only the example values are gone).
- [ ] **Step 5: Commit** — `git commit -m "Gear item and certification: acts are pills, deletes stay quiet (#5)"`

---

### Task 7: *Not set* — `FormField` owns the empty word

**Files:**
- Modify: `src/components/FormField.tsx` (prop list ~130–270, input ~420–430, value slot ~474–483)
- Modify: `src/screens/NewPlaceScreen.tsx` (drop `placeholder={t('newPlace.optional')}` at :857, :888, :908, :1094, :1107, :1125, :1161, :1178, :1190, :1205), `src/screens/AccountScreen.tsx` (:651, :873, :904 pass `emptyWord={null}`)
- Modify: `src/i18n/en.ts`, `cs.ts` (drop `newPlace.optional` if nothing reads it)
- Test: `src/components/FormField.test.tsx`, `src/screens/NewPlaceScreen.test.tsx`, `src/screens/AccountScreen.test.tsx`

**Interfaces:**
- Produces: `FormField` prop `emptyWord?: string | null` — default `t('form.notSet')`; `null` = blank as today; an explicit `placeholder` still wins (Settings' *Dives before Ponor* keeps its `0`).
- Produces: style `formFieldNotSet` (Archivo 15, `fgMuted`, right-aligned in the value slot; left on a stacked/multi-line field's first line).

- [ ] **Step 1: Write the failing tests** (`FormField.test.tsx`):
  - `it('reads Not set while an empty number row is unfocused, without its unit')` — `unit="m"`, `value=""` → text `Not set`, no `m`.
  - `it('drops Not set on focus and shows the caret’s unit')` — focus the input → no `Not set`, `m` present; `onChangeText('2')` → `2` and `m`; blur with `''` → `Not set` again.
  - `it('never makes Not set the input’s placeholder')` — the `TextInput`'s `placeholder` prop is `undefined` on a unit row.
  - `it('reads Not set in an empty text row and an empty multi-line block')`.
  - `it('lets an explicit placeholder win, and emptyWord={null} stay blank')`.
  - `it('announces Not set as the value')` — the input's accessibility value text is `Not set` while empty.
  - `it('reads Nevyplněno in Czech')`.
  - NewPlace: `it('reads Not set where it said optional')`; Account: `it('keeps the sign-in fields blank')`.
- [ ] **Step 2: Run** `npx jest src/components/FormField.test.tsx src/screens/NewPlaceScreen.test.tsx src/screens/AccountScreen.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement** — the word is a `Text` drawn in the value slot while `value === ''`, unfocused, not cleared and no explicit placeholder; the `TextInput` stays mounted (the card's press still focuses it). The unit renders only when the word does not.
- [ ] **Step 4: Run** `npx jest src/components src/screens` — Expected: PASS after updating any existing assertion that expected a bare unit or `optional` (list each changed assertion in the commit body).
- [ ] **Step 5: Commit** — `git commit -m "An empty value reads Not set, and the caret never meets it (#5)"`

---

### Task 8: The dive form's own rows

**Files:**
- Modify: `src/screens/DiveFormScreen.tsx` (`PlaceField` ~1300–1400: empty word `t('form.notSet')` instead of `chooseSite`/`chooseCentre` at :1167–1169; `RowMark kind="page"` after the value in every state, before the carry state and the ring)
- Modify: `src/screens/DiveFormGas.tsx` (:551 and :726 — *Not set* unless every stored tank's `sizeBasis` is `'not_specified'`; *Remove* ~845 → `OutlinePill destroys`)
- Modify: `src/i18n/en.ts`, `cs.ts` (`field.cleared`: `Not set · cleared` / `Nevyplněno · vymazáno`; drop `form.chooseSite`/`chooseCentre` only if the picker's title does not read them)
- Modify: `src/screens/NewPlaceScreen.tsx` (near-match rows ~1247 end in `RowMark kind="page"`; `PositionRow` ~1379 gains `mark?: RowMarkKind`, `page` for *Choose on map* / *Pinned on map*, none for *Use current position*)
- Test: `src/screens/DiveFormScreen.test.tsx`, `src/components/FormField.test.tsx`, `src/components/OptionChips.test.tsx`, `src/screens/NewPlaceScreen.test.tsx`

**Interfaces:**
- Consumes: `RowMark`, `OutlinePill`, `FormField`'s empty word (Task 7).
- Produces: `export function emptyRigWord(stored: readonly StoredTank[]): string` in `DiveFormGas.tsx` — `t('field.notSpecified')` when `stored.length > 0 && stored.every((tank) => tank.sizeBasis === 'not_specified')`, else `t('form.notSet')`.

- [ ] **Step 1: Write the failing tests**
  - `it('reads Not set › in an empty Site and Centre')`; `it('keeps › after a picked site, before the ring')` — order of children: value, `row-mark-page`, ring; `it('puts › before the return mark and ring on a carried place')`; `it('reads Not set · cleared with › after clearing a carried place')` (Review Focus 5).
  - `it('reads Not set on a cylinder with no size, Not specified on one the diver marked so')` (back gas and an extra cylinder).
  - `it('draws an extra cylinder’s Remove as a pill with muted words')`.
  - `it('reads Not set · cleared on a cleared text row and chip group')` (FormField, OptionChips).
  - NewPlace: `it('ends each near match and Choose on map in ›, and leaves Use current position unmarked')`.
- [ ] **Step 2: Run** `npx jest src/screens/DiveFormScreen.test.tsx src/screens/NewPlaceScreen.test.tsx src/components/OptionChips.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement** as above; pressed fills on these screens' Pressables.
- [ ] **Step 4: Run** `npx jest src/screens src/components` — Expected: PASS after updating assertions on `Choose a site`, `— cleared` and `Not specified` (list them in the commit body).
- [ ] **Step 5: Commit** — `git commit -m "The form: places keep ›, empty cylinders read Not set, Remove is a quiet pill (#5)"`

---

### Task 9: Lists, pills and every remaining Pressable — and the guards

**Files:**
- Modify: `src/screens/DiveSitesScreen.tsx` (`RegionPill` ~226–275: line-size › in the plain pill after *All*, and in the inverted pill's name half before its ×), `src/screens/MapScreen.tsx` (`MapPill` ~329: `mark?: 'page' | 'out'` — *All sites*, *All centres*, *Site page* `page`; *Directions* `out`)
- Modify (pressed only): `DiveRow.tsx`, `ChoiceGrid.tsx` (chosen → `dim`, else `row`), `ClearFieldControl.tsx`, `InfoMark.tsx`, `ReorderControls.tsx`, `DayStrip.tsx`, `ActionCapsule.tsx`, `MapPickCard.tsx`, `EmptyState.tsx`, `AccountOfferCard.tsx`, `RatingField`, sheets (`InfoSheet`, `ConfirmSheet`, `MapLayersSheet`, the ⋯ sheet, `PairingSheet` — rows `row`, scrims none), list screens (`DivesScreen`, `DiveCentersScreen`, `RegionsScreen`, `SiteDivesScreen`, `SearchScreen`, `PlacePickerScreen`, `PlacePositionScreen`, `AddProfileScreen`, `AddProfileGas`, `AccountScreen`), and any Pressable Tasks 2–8 did not touch
- Create: `src/theme/pressableParity.test.ts`
- Test: `src/screens/DiveSitesScreen.test.tsx`, `src/screens/MapScreen.test.tsx`

**Interfaces:**
- Consumes: `RowMark`, `pressedStyle`.

- [ ] **Step 1: Write the failing tests**
  - `it('marks the Region pill with a line-size ›, chosen or not')`; `it('leaves the site rows unmarked')` (pick 2 B).
  - Map: `it('marks All sites, All centres and Site page with ›, and Directions with ↗')`.
  - `pressableParity.test.ts` (reads `src/screens/*.tsx` and `src/components/**/*.tsx`, not tests):
    - `it('gives every Pressable a pressed state')` — each `<Pressable` element's `style=` is `pressedStyle(…)` or its children are a function of `pressed` (`OutlinePill`), unless the file and line are on a commented allowlist (scrims; `FormField`'s card, whose focus fill is its answer; the map's own surface).
    - `it('marks every row that leaves for a page or another app')` — every file that calls `router.push(` / `router.navigate(` / `openWebsite(` / `openContact(` / `openInMaps(` / `mapsSearchUrl(` / `Linking.openSettings(` from a Pressable also renders `RowMark` or `OutlinePill … mark=`, unless on the allowlist with its reason: list screens (pick 2 B), header words and back controls, the primary button, capsule glyphs, sheet rows, map marks, the `+` pills and the dashed *Add item* tile.
- [ ] **Step 2: Run** `npx jest src/theme/pressableParity.test.ts src/screens/DiveSitesScreen.test.tsx src/screens/MapScreen.test.tsx` — Expected: FAIL, naming the Pressables still bare.
- [ ] **Step 3: Implement** — the two pills' marks, then `pressedStyle` on every Pressable the guard names, until it passes with the allowlist as short as the rule allows.
- [ ] **Step 4: Run the whole suite and CI's checks**

Run: `npm run typecheck && npm run lint && npm test -- --ci`
Expected: all green; test count ≥ 6113 + the new ones.

- [ ] **Step 5: Commit** — `git commit -m "Lists stay unmarked, pills say where they go, everything answers the finger; guards (#5)"`

---

### Task 10: DESIGN.md

**Files:**
- Modify: `DESIGN.md`

- [ ] **Step 1: Make the edits the spec lists under *DESIGN.md*** — §0.6's chevron paragraph (~357) becomes the mark table; §0.6's empty-value rules (~171 *call to action*, the 2026-11-14 unit rule) become *Not set*; a new §0.6 paragraph on pressed fills; each passage that deferred to #5 answered in place (search `#5`: ~212, ~228, ~302, ~319, ~367, ~1295, ~1324, ~1372); §3's Settings acts (~541 and the export/delete text); §10 M1d (~1127) gains the line that it now holds inside a pill; §9's shelf entry (~1070–1074) closed and #5 removed from *Still after v1* (~1416); one new §10 entry: the owner's call (› may mean a page), picks 1 B · 2 B · 3 B · 4 A · 5 B, and what they replace.
- [ ] **Step 2: Check** — `grep -n "never spent on navigation\|No mark says so\|is #5's\|#5's to decide" DESIGN.md` returns only history lines that now say what #5 settled.
- [ ] **Step 3: Commit** — `git commit -m "DESIGN.md: the mark table, Not set, pressed fills (#5)"`

---

### Task 11: The simulator, side by side with the board

- [ ] **Step 1: Build and run a dev build** on an iPhone simulator from this worktree (Metro on a port ≥ 8082, a gitignored `.claude/launch.json` in the worktree if needed).
- [ ] **Step 2: Capture, dark and light, English and Czech** — the dive detail (paired and hand-typed site), a centre's page, a site's page (head and foot), Settings (top, foot, an export held), the Sites directory (with and without a region), the dive form (empty, a picked site, a carried site cleared, a number row being typed into), a gear item's page, a certification's page.
- [ ] **Step 3: Compare with the board's strips 1–7** and fix what differs; list any deliberate difference for the PR's *Needs your call*.
- [ ] **Step 4: Rebase on `origin/main`**, re-run `npm run typecheck && npm run lint && npm test -- --ci`, and re-check rows that arrived meanwhile (#57's *Report this site* → ›, Settings' *Contact us* → ↗).
- [ ] **Step 5: Stop and ask the owner** before pushing or opening the PR (`issue-5-pressable-rows`, body `Closes #5`).

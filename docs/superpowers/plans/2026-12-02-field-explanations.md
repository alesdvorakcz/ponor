# Field explanations (#46) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A ⓘ mark beside ten form fields and six computed detail rows opens a sheet that explains the field, or works the computed figure out with the dive's own numbers.

**Architecture:** One `InfoSheet` per screen behind a context (`InfoSheetProvider` / `useInfoSheet`), one `InfoMark` drawn by a shared `FieldLabel` at every label site the list touches, the words in a new i18n namespace `info`, and a pure `format/working.ts` that builds each computed sheet from `derived.ts`'s own functions so a sum cannot disagree with its row. Archivo 400 Italic joins the bundled faces for the two approved strings that name another field.

**Tech Stack:** Expo SDK 58 / React Native, TypeScript, react-native-svg, i18next (own `t`), Jest + @testing-library/react-native.

**Spec:** `docs/superpowers/specs/2026-12-02-field-explanations-design.md` (read it first; it is the authority where this plan is silent). The approved words: `/Users/alesdvorak/Sources/logbook/.superpowers/kept/issue-46/canvas/words46.py` (git-ignored, main checkout).

## Global Constraints

- Colour: the mark, the sheet and the working are tokens only (`fgMuted`, `fg`, `sheet`, `sheetItem`, `scrim`, `action`, `actionFg`, `border`); no hex literal outside `tokens.js` (§0.1/§0.2). Every new size/spacing is a named style in `src/theme/styles.ts`.
- Tap targets ≥ 48 pt (§0.5): the mark's `hitSlop` makes 48 × 48 around a 17 pt drawing; a row carrying a mark keeps ≥ 16 pt clear between the mark and its value slot.
- Words: the board's (`words46.py`) word for word, except `<i>…</i>` is kept as markup and rendered italic; scale step names come from `options.visibility|waves|current|surge|weightsFeel`, never repeated.
- Czech never declines a mix name or a figure through a preposition (`kyslík · Vzduch`; `v průměrné hloubce 14,2 m`).
- Marks on the form: Time in, Avg depth, Gas, Cylinder, Pressure (back gas only: first back-gas entry / first pressure row), Visibility, Waves, Current, Surge, Weighting. None on Max depth, Duration, O₂, He, extra cylinders, Settings.
- Marks on the detail: Time out, Surface interval, Gas used, RMV, every N₂ and MOD row; the whole row is the target.
- Never nags: no badge, highlight or prompt anywhere; the sheet's only action is *Close*.
- Run CI's exact checks before calling a task done: `npm run typecheck && npm run lint && npm test -- --ci`.
- Commits: small, English, imperative, on branch `issue-46-field-explanations`; no push without the owner's word.

## Review Focus

1. **A Czech label that wraps** (e.g. *Prům. hloubka* led by its glyph, *Vyvážení*) with the mark: the mark stays after the label, the value is not pushed off the row, the 48 pt target does not reach the value. → Task 5 asserts the clear gap style; the simulator pass (Task 9) checks the wrap.
2. **Pressing near the mark on a row that is itself pressable** (Cylinder row toggles; a text row's label focuses its input): the sheet opens and the row neither toggles nor focuses. → Task 5 test `pressing the mark does not toggle the cylinder row`.
3. **A computed row whose inputs are partly missing or void** (a cylinder with no end pressure among two; a contradictory pressure voiding gas used): the sheet lists only what `gasUsedLitres` counted, and a void total has no row and so no sheet. → Task 2 and Task 3 tables.
4. **Imperial units**: every computed sheet's result ends with exactly the row's value. → Task 3 `ends with the row's own value` table includes imperial dives.
5. **A scale with nothing picked, or a stored value from a newer client** (waves 7): no step inverted, no crash. → Task 4 sheet test and Task 6 form test.

---

### Task 1: The italic face and an emphasis renderer

**Files:**
- Modify: `src/theme/tokens.js` (fonts map + `fontFiles` derivation), `src/theme/tokens.d.ts` if it lists keys, `src/theme/fonts.ts` (`iosFonts`), `src/theme/loadFonts.web.ts` (`WEB_FONT_SOURCES`), `src/theme/fonts.test.ts`
- Create: `src/components/EmphasisText.tsx`, `src/components/EmphasisText.test.tsx`

**Interfaces:**
- Produces: font key `'sans-italic'` (Android/web name `Archivo_400Regular_Italic`, iOS PostScript `Archivo-Italic` — read from the .ttf's name table, id 6); `EmphasisText({ text, style, emphasisStyle }: { text: string; style: StyleProp<TextStyle>; emphasisStyle: StyleProp<TextStyle> }): JSX.Element` — one `Text` with `style`, `<i>…</i>` runs as nested `Text` with `emphasisStyle`.

- [ ] **Step 1: Failing tests.** `fonts.test.ts`: extend the existing expectations so the bundled set includes `Archivo_400Regular_Italic` and its path resolves to `@expo-google-fonts/archivo/400Regular_Italic/Archivo_400Regular_Italic.ttf` (the existing "resolves each to a real bundled asset" test then covers it). `EmphasisText.test.tsx`: `renders plain text as one run`; `renders "a <i>b</i> c" as three runs with the middle one in the emphasis style`; `renders two emphasised runs`; `prints an unmatched "<i>" as text` (`'a <i>b'` → text content `a <i>b`, no emphasis run); `never treats any other tag as markup` (`'<b>x</b>'` printed as is).
- [ ] **Step 2: Run** `npx jest src/theme/fonts.test.ts src/components/EmphasisText.test.tsx` — expect FAIL.
- [ ] **Step 3: Implement.** Add `'sans-italic': 'Archivo_400Regular_Italic'` to `fonts`; make `fontFiles` split a name at its **first** `_` only (`const [family, ...rest] = name.split('_'); const variant = rest.join('_')`); add `'sans-italic': 'Archivo-Italic'` to `iosFonts`; import `Archivo_400Regular_Italic` from `@expo-google-fonts/archivo/400Regular_Italic` into `WEB_FONT_SOURCES`. Write `EmphasisText` (a regex split on `/(<i>.*?<\/i>)/`; anything else is literal).
- [ ] **Step 4: Run** the two test files, then `npm run typecheck`. Expect PASS.
- [ ] **Step 5: Commit** `Fonts: Archivo italic for a field named in running text (#46)`.

### Task 2: Gas used, cylinder by cylinder, in derived.ts

**Files:**
- Modify: `src/domain/derived.ts`, `src/domain/derived.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface GasUsedPart { index: number; usedBar: number; sizeL: number; count: number; litres: number }
  export function gasUsedParts(tanks: Tank[]): GasUsedPart[] | null // null = no cylinder counted, or the total is void
  ```
  `gasUsedLitres(tanks)` returns the sum of `gasUsedParts(tanks)`'s `litres`, or `null` exactly when it does today. `'gasUsedParts'` joins `SHARED_ARITHMETIC_EXPORTS` (it is arithmetic the detail renders through `gasUsedLitres`, not a value of its own — the detail screen's census test reads that list).

- [ ] **Step 1: Failing tests** in `derived.test.ts`: `gasUsedParts lists each counted cylinder with its own used bar, size and count` (single 12 l 200→60: one part `{index:0, usedBar:140, sizeL:12, count:1, litres:1680}`; twinset 12 l 200→60: `count:2, litres:3360`; back gas + stage where the stage has no end pressure: one part, index 0); `gasUsedParts is null where gasUsedLitres is null` (no tanks; a contradictory pressure 60→200; a negative size); `gasUsedLitres equals the sum of its parts` over every fixture the file's existing `gasUsedLitres` tests use (loop them).
- [ ] **Step 2: Run** `npx jest src/domain/derived.test.ts` — expect FAIL (`gasUsedParts` is not a function).
- [ ] **Step 3: Implement** `gasUsedParts` by moving `gasUsedLitres`' loop into it (same skip/void rules, same `tankGas`/`sizeGas`/`countGas` classification), then `gasUsedLitres = parts === null ? null : sum`. Keep `gasUsedLitres`' `counted > 0` and finiteness rules.
- [ ] **Step 4: Run** `npx jest src/domain src/screens/DiveDetailScreen.test.tsx` — expect PASS (the detail census must still count 7 marks).
- [ ] **Step 5: Commit** `Derived: gas used cylinder by cylinder, one owner of the rules (#46)`.

### Task 3: The working — format/working.ts

**Files:**
- Create: `src/format/working.ts`, `src/format/working.test.ts`

**Interfaces:**
- Consumes: `timeOut`, `surfaceIntervalMin`, `gasUsedParts`, `gasUsedLitres`, `rmv`, `mod`, `nitrogenPct` (derived.ts); `formatGasUsed`, `formatRmv`, `formatDepth`, `formatSurfaceInterval`, `formatPercent`, `formatTankRole`, `formatPressureRange`, `formatDiveDate` (display.ts); `figureText(value, decimals)` (units.ts); i18n keys from Task 4.
- Produces:
  ```ts
  export interface WorkingLine { figure: string; note: string }
  export interface Working { value: string; mark: '=' | '≈'; lines: WorkingLine[]; result: string; notes: string[] }
  export function timeOutWorking(dive: Pick<Dive,'timeIn'|'durationMin'>): Working | null
  export function surfaceIntervalWorking(previous: Pick<Dive,'date'|'timeIn'|'durationMin'>, previousNumber: number | null, dive: Pick<Dive,'date'|'timeIn'>): Working | null
  export function gasUsedWorking(tanks: Tank[], units: UnitSystem, assumedSource: string | null): Working | null
  export function rmvWorking(dive: Pick<Dive,'tanks'|'avgDepthM'|'durationMin'>, units: UnitSystem, assumedSource: string | null): Working | null
  export function modWorking(tank: Pick<Tank,'o2Pct'|'hePct'>, units: UnitSystem): Working | null
  export function n2Working(tank: Pick<Tank,'o2Pct'|'hePct'>): Working | null
  ```
  `value` is exactly the detail row's string; each function returns `null` exactly when the row is not drawn. `assumedSource` is the caption the form shows (`form.usualIn`/`form.usualSize`), or `null` when the figure leans on no assumed size.

- [ ] **Step 1: Failing tests** (`working.test.ts`, language `en` unless stated):
  - `timeOutWorking` → lines `[{figure:'10:05',note:'time in'},{figure:'47 min',note:'duration'}]`, result `10:05 + 47 min = 10:52`.
  - `surfaceIntervalWorking` (previous #128 07:50 + 44 min, same day; this 10:05) → lines `08:34 · dive #128 surfaced · 07:50 + 44 min`, `10:05 · this dive went in`; result `10:05 − 08:34 = 1 h 31 min`; `notes: ['It needs the time in of both dives.']`. Previous on the day before → its note names the date (`info.working.surfacedOn`).
  - `gasUsedWorking` single 12 l 200→60 → lines `140 bar · 200 → 60 bar`, `12 l · the cylinder’s size`; result `140 bar × 12 l = 1680 l`; twinset → result `140 bar × 12 l × 2 = 3360 l` and notes contain the twinset sentence; sidemount 12 l pair 200→60 / 200→80 → two lines (`1680 l · Left · 140 bar × 12 l`, `1440 l · Right · 120 bar × 12 l`), result `1680 + 1440 = 3120 l`; assumed size → `mark '≈'`, first line figure prefixed `≈ `, ` = ` in result replaced by ` ≈ `, last note is the assumed sentence naming `12 l` and the source.
  - `rmvWorking` (12 l 200→60, avg 14.2, 47 min) → lines `1680 l · gas used · 140 bar × 12 l`, `2.42 bar · at 14.2 m · 14.2 ÷ 10 + 1`, `47 min · duration`; result `1680 ÷ 2.42 ÷ 47 = 14.8 l/min`; notes `['2.42 bar is the pressure at your average depth: 1 bar of air, and 1 bar for every 10 m of water.']`; with two counted cylinders the first line's note is `gas used · all cylinders`.
  - `modWorking` EAN32 → lines `32 % · oxygen · EAN32`, `4.38 bar · where it reaches 1.4 · 1.4 ÷ 0.32`; result `(4.38 − 1) × 10 = 33.8 m`. Air works too (`= 56.7 m`).
  - `n2Working` EAN32 → result `100 − 32 − 0 = 68 %`; trimix 21/35 → `100 − 21 − 35 = 44 %`.
  - **`ends with the row's own value`** — a table over metric and imperial dives (single, twinset, sidemount, stage + back gas, assumed, air, nitrox, trimix): `working.result.endsWith(working.value)` and `working.value` equals what `DiveDetailScreen` prints for that row (`formatGasUsed(gasUsedLitres(t),u)`, `formatRmv(rmv(d),u)`, `formatDepth(mod(o2),u)`, …). Imperial result reads `… = 14.8 l/min ≈ 0.52 cu ft/min` (metric sum, converted tail).
  - Czech: `rmvWorking` in `cs` → `2,42 bar · v průměrné hloubce 14,2 m · 14,2 ÷ 10 + 1`, result `1680 ÷ 2,42 ÷ 47 = 14,8 l/min`; `modWorking` → `32 % · kyslík · EAN32`.
  - `null` cases: no time in; previous without time in; void gas; avg depth missing (RMV); O₂ missing.
- [ ] **Step 2: Run** `npx jest src/format/working.test.ts` — expect FAIL.
- [ ] **Step 3: Implement** with `figureText` for every hand-printed number (ambient pressure 2 decimals; `1.4 ÷ O₂` 2 decimals; O₂ fraction 2 decimals), the app's formatters for every figure the row also prints, and i18n strings for every word. **This task adds the strings it uses** to `en.ts`/`cs.ts` — `info.working.*`, `info.computed.surfaceInterval.note`, `info.computed.gasUsed.twinset`, `info.computed.rmv.ambientNote` and `info.assumed`, as listed under Task 4's Interfaces; Task 4 adds the rest of the `info` namespace. The imperial tail is ` ≈ ` + the row's imperial value, appended to the metric result.
- [ ] **Step 4: Run** the file — expect PASS.
- [ ] **Step 5: Commit** `Working: a computed figure, worked out with the dive's numbers (#46)`.

### Task 4: The words (i18n) and the sheet

**Files:**
- Modify: `src/i18n/en.ts`, `src/i18n/cs.ts` (new top-level `info` namespace inside `translation`)
- Create: `src/components/InfoSheet.tsx`, `src/components/InfoSheet.test.tsx`
- Modify: `src/theme/styles.ts` (new `info*` styles)

**Interfaces:**
- Produces:
  ```ts
  export type FieldInfoKey = 'timeIn'|'avgDepth'|'gas'|'cylinder'|'pressure'|'visibility'|'waves'|'current'|'surge'|'weighting';
  export type InfoContent =
    | { kind: 'field'; key: FieldInfoKey; chosen?: number | null }   // the sheet titles itself: fieldInfoTitle(key)
    | { kind: 'computed'; title: string; lead: string; working: Working; why?: string };
  export function InfoSheetProvider({ scheme, children }: { scheme: ColorScheme; children: ReactNode }): JSX.Element;
  export function useInfoSheet(): { open: (content: InfoContent) => void };   // throws outside a provider
  export const FIELD_INFO_STEPS: Record<'visibility'|'waves'|'current'|'surge'|'weighting', readonly string[]>; // the option values, in order
  export function fieldInfoTitle(key: FieldInfoKey): string; // the field's own label: t('field.timeIn'|'field.avgDepth'|'field.gas'|'field.cylinder'|'field.pressure'|'field.visibility'|'field.waves'|'field.current'|'field.surge'|'field.weighting')
  ```
  A sidemount's first pressure row is labelled *Left* on the form, but its sheet and its mark's announcement say *Pressure* — the field, not the side.
- i18n keys (both languages): `info.close`, `info.where`, `info.ponor`, `info.thisDive`, `info.why`, `info.about` (`'About {{label}}'` / `'Vysvětlení: {{label}}'`), `info.howWorkedOut` (`'Shows how it is worked out'` / `'Ukáže, jak se počítá'`); per field `info.field.<key>.lead|where|ponor` and for scales `info.field.<key>.steps.<value>` (keys = the option values: `high|average|low`, `0|1|2|3`, `under|good|over`); per computed row `info.computed.<timeOut|surfaceInterval|gasUsed|rmv|mod|n2>.lead` (+ `surfaceInterval.why`, `.note`; `gasUsed.twinset`; `rmv.ambientNote`); working words `info.working.*` (`timeIn`, `duration`, `surfaced` `'dive #{{number}} surfaced · {{timeIn}} + {{duration}}'` / `'ponor #{{number}} skončil · {{timeIn}} + {{duration}}'`, `surfacedOn` (adds `{{date}}`), `surfacedPrevious` (no number: `'the previous dive surfaced · …'` / `'předchozí ponor skončil · …'`), `wentIn`, `usedPressure`, `size`, `gasUsedOne` `'gas used · {{working}}'`, `gasUsedAll` `'gas used · all cylinders'` / `'spotřeba plynu · všechny láhve'`, `ambient` `'at {{depth}} · {{avg}} ÷ 10 + 1'` / `'v průměrné hloubce {{depth}} · {{avg}} ÷ 10 + 1'`, `oxygen` `'oxygen · {{mix}}'` / `'kyslík · {{mix}}'`, `reaches` `'where it reaches 1.4 · 1.4 ÷ {{fraction}}'` / `'kde dosáhne 1,4 · 1,4 ÷ {{fraction}}'`, `oxygenOnly` `'oxygen'`/`'kyslík'`, `helium` `'helium'`), `info.assumed` (`'The size is assumed: {{size}}, {{source}}. Pick the cylinder you dived in Edit and the figure is exact.'` / `'Objem je předpoklad: {{size}}, {{source}}. Vyberte v Upravit láhev, se kterou jste se potápěli, a číslo bude přesné.'`). Every other sentence is `words46.py`'s, keeping its `<i>…</i>`.

- [ ] **Step 1: Failing tests** (`InfoSheet.test.tsx`): `opens a field sheet with its title, lead, where and what Ponor does` (avgDepth, en); `renders a step list for a scale with the chosen step inverted` (waves, chosen 2 → the `Medium` pill has the inverted style, the others not; waves rows carry `ConditionIcon`); `inverts no step when nothing is chosen` and `when chosen is out of range` (7); `renders a computed sheet: value with its mark, lead, This dive card, lines, result, notes` (a `Working` literal); `renders "<i>" runs italic` (visibility lead → a nested Text with the `sans-italic` family); `closes on Close and on the scrim`; `useInfoSheet throws outside a provider`; `scrolls when tall` (the body is a `ScrollView` with `maxHeight` style). Add an i18n test in `src/i18n/index.test.ts`: `gives every info field and step a sentence in both languages` (loop `FieldInfoKey` and `FIELD_INFO_STEPS`).
- [ ] **Step 2: Run** `npx jest src/components/InfoSheet.test.tsx src/i18n` — expect FAIL.
- [ ] **Step 3: Implement** the namespace (en + cs), the styles (`infoSheetBody`, `infoTitle` Archivo SemiBold 20, `infoValue` mono 15 muted, `infoLead`/`infoText` Archivo 15/21 `fg`, `infoItalic` = `fonts['sans-italic']`, `infoHeading` mono 10.5 uppercase tracked muted, `infoStepPill` 96×30 r 15 `sheetItem`, `infoStepPillChosen` `action`, `infoStepLabel`/`infoStepLabelChosen`, `infoStepText` Archivo 14/19, `infoCard` `sheetItem` r 14 pad 12/14, `infoLineFigure` mono 15 width 82 right-aligned, `infoLineNote` mono 11.5 muted, `infoResult` mono 15 with a hairline `border` above, `infoNote` mono 11.5 muted), and `InfoSheet` on `recordSheetScrim` / `recordSheet` / `recordSheetCancel` like `RecordActionsSheet` (Modal transparent fade). Opening calls `Keyboard.dismiss()`. Body in a `ScrollView` capped at 70 % of the window height.
- [ ] **Step 4: Run** the files + `npm run typecheck` — expect PASS.
- [ ] **Step 5: Commit** `Info sheet: what a field is, where to find it, what Ponor does (#46)`.

### Task 5: The mark, drawn by one label component

**Files:**
- Create: `src/components/InfoMark.tsx`, `src/components/FieldLabel.tsx`, `src/components/InfoMark.test.tsx`
- Modify: `src/components/FormField.tsx`, `src/components/OptionChips.tsx`, `src/components/DateTimeField.tsx`, `src/screens/DiveFormGasFields.tsx` (`PressurePairRow`, `GasMixField`), `src/screens/DiveFormGas.tsx` (`CylinderSummaryRow`, `BackGasPressureRows`, the back-gas `GasMixField` call at ~363), `src/theme/styles.ts`

**Interfaces:**
- Consumes: `useInfoSheet`, `FieldInfoKey`, `InfoContent` (Task 4).
- Produces: `InfoMark({ label, onPress, scheme }: { label: string; onPress: () => void; scheme: ColorScheme })` (17 pt SVG: circle r 6.9 / viewBox 16, stroke 1.25, dot r 1 at (8, 4.85), stem (8, 7.2)→(8, 11.55) stroke 1.5, all `fgMuted`; `hitSlop` to 48 × 48; role button; announces `t('info.about', { label })`); `FieldLabel({ label, scheme, info, chosen, leading }: { label: string; scheme: ColorScheme; info?: FieldInfoKey; chosen?: number | null; leading?: ReactNode })` — the label `Text` (`formFieldLabel`), the optional leading glyph (`formFieldLabelLed`), and when `info` is set the mark 7 pt after it, announced with `fieldInfoTitle(info)` and opening `{ kind: 'field', key: info, chosen }`. Optional prop `info?: FieldInfoKey` on `FormFieldProps`, `OptionChipsProps`, `DateTimeFieldProps`, `PressurePairRow`'s props, `GasMixFieldProps` (`info?: boolean` there, forwarding `'gas'`); `CylinderSummaryRow` always passes `'cylinder'`. A row carrying a mark gets the `formFieldRowInfo` style (≥ 16 pt clear before the value; e.g. `gap: 16`).
- Each label site renders exactly today's tree when `info` is absent (existing snapshot-free tests stay green).

- [ ] **Step 1: Failing tests** (`InfoMark.test.tsx` + additions to `OptionChips.test.tsx`, `FormField.test.tsx`, `DateTimeField.test.tsx`): `draws the mark in fgMuted with a 48 pt target` (`hitSlop` computed from the drawing size reaches 48); `announces "About Avg depth"`; `opens the provider's sheet with the field's key and title`; `OptionChips passes the chosen option's index` (waves value 2 → `chosen: 2`; nothing picked → `null`); `renders no mark and today's tree without info`; **`pressing the mark does not toggle the cylinder row`** (render the back-gas cylinder row inside a provider; press the mark; the row's `onToggle` is not called and the sheet is open); `pressing the mark does not focus the text input` (FormField with info: press the mark; the input's `focus` mock not called). Run the existing `unexpectedGraphics` guard over a rendered `FieldLabel` with a mark: returns `[]`.
- [ ] **Step 2: Run** `npx jest src/components` — expect FAIL.
- [ ] **Step 3: Implement** `InfoMark`, `FieldLabel`, then swap each touched label site's `<Text style={styles.formFieldLabel}>` for `<FieldLabel …/>`, threading `info`. `BackGasPressureRows` passes `info="pressure"` for `position === 0` only; the back-gas `GasMixField` call passes `info`, the extra-cylinder call (~786) does not.
- [ ] **Step 4: Run** `npx jest src/components src/screens/DiveFormScreen.test.tsx` — expect PASS.
- [ ] **Step 5: Commit** `Info mark: ⓘ after a field's label, one label component draws it (#46)`.

### Task 6: The form and Fill in carry the marks

**Files:**
- Modify: `src/screens/DiveFormScreen.tsx` (wrap the screen in `InfoSheetProvider`; pass `info` to the `avgDepthM`, `timeIn`, `visibility`, `waves`, `current`, `surge`, `weightsFeel` fields through `ControlledTextField` / `ControlledDateTimeField` / `ControlledOptionField`), `src/screens/DiveFormTextField.tsx` (thread `info`)
- Test: `src/screens/DiveFormScreen.test.tsx`, `src/screens/DiveFormScreen.fill.test.tsx`

**Interfaces:**
- Consumes: `info` props (Task 5), `InfoSheetProvider` (Task 4).

- [ ] **Step 1: Failing tests:** `marks exactly the fields #46 explains` — open every group, collect the `About …` buttons' labels, expect exactly `['About Time in','About Avg depth','About Gas','About Cylinder','About Pressure','About Visibility','About Waves','About Current','About Surge','About Weighting']` in form order; `adds no mark to an extra cylinder` (add a stage: still one `About Gas`, one `About Pressure`); `marks only the first side of a sidemount pair`; `opens the waves sheet with the picked level inverted` (pick Medium, press `About Waves`); `opens a scale sheet with nothing picked`; Fill in: `marks the rows it asks for` (a dive missing end pressure + usual avg depth → `About Pressure`, `About Avg depth` present; `About Waves` absent when not asked).
- [ ] **Step 2: Run** the two files — expect FAIL.
- [ ] **Step 3: Implement** the wiring.
- [ ] **Step 4: Run** `npm test -- --ci src/screens` — expect PASS (including `unexpectedGraphics` over the form).
- [ ] **Step 5: Commit** `Dive form: explanations on the fields that need one (#46)`.

### Task 7: The detail's computed rows open their working

**Files:**
- Modify: `src/screens/DiveDetailScreen.tsx` (`Field` gains `info?: () => InfoContent`; `Row` renders a `Pressable` with the mark after the label when `info` is set — label `field.labelValue`, hint `info.howWorkedOut`; wrap the screen in `InfoSheetProvider`; build the six rows' content from Task 3; `cylinderFields` attaches N₂/MOD info per tank; the assumed source from the dive's site country as `DiveFormGas.tsx:536-537` names it)
- Test: `src/screens/DiveDetailScreen.test.tsx`

**Interfaces:**
- Consumes: `timeOutWorking`, `surfaceIntervalWorking`, `gasUsedWorking`, `rmvWorking`, `modWorking`, `n2Working` (Task 3); `InfoMark`, `InfoSheetProvider`, `useInfoSheet` (Tasks 4–5). The previous dive's number is `numbers.get(previous.id) ?? null`.

- [ ] **Step 1: Failing tests:** `makes every computed row a button that opens its working` (the fixture of "marks every value this screen reads from derived.ts as computed": press each `=` row; the sheet shows its result string, e.g. `1680 ÷ 2.42 ÷ 47 = 14.8 l/min`); `names the previous dive by its number in the surface interval`; `carries ≈ through an assumed size and names where it came from` (site in Croatia → `usual in Croatia`); `leaves a non-computed row unpressable` (Water temp has no button role); `gives each cylinder's MOD its own working` (back gas Air + deco EAN50 → two MOD buttons, `56.7 m` and `18.0 m`); the existing census test still counts 7 `=` marks with the sheet closed; `unexpectedGraphics` stays `[]`.
- [ ] **Step 2: Run** `npx jest src/screens/DiveDetailScreen.test.tsx` — expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the file, then the full suite — expect PASS.
- [ ] **Step 5: Commit** `Dive detail: a computed figure explains itself with the dive's numbers (#46)`.

### Task 8: DESIGN.md

**Files:**
- Modify: `DESIGN.md` (§0.2 type line: Archivo 400 italic for a field named in running text; §0.6: the mark, the sheet, the detail's computed rows pressable with the mark as their only cue — answering #5 for these rows only; §2.2: which fields carry a mark, back gas only, none on *Dives before Ponor*; §9: #46 built, and **a new native build is owed** for the italic face; §10: one entry per pick and builder call — ⓘ over ? and per-group, a sheet over inline, the dive's own numbers, back gas only, imperial working shown in the arithmetic's units with a converted tail, no mark on *Dives before Ponor*, the italic face)

- [ ] **Step 1:** Write the sections in the file's existing voice (past entries in §10 show the form). Record the words written by the builder (not on the board) as listed in the PR for the owner's review.
- [ ] **Step 2: Run** `npm test -- --ci` (some tests read DESIGN.md) — expect PASS.
- [ ] **Step 3: Commit** `DESIGN.md: field explanations (#46)`.

### Task 9: Simulator pass and PR

- [ ] **Step 1:** Native dev build with the italic face (`expo run:ios` against the worktree, as #44's pass did: Metro on 8082+ via a git-ignored `.claude/launch.json` in the worktree). Check on an iPhone simulator, dark + light, en + cs: the form's ten marks (and a wrapped Czech label), *Fill in*, each detail sheet, a scale sheet with a picked step, the assumed RMV, italic in the Visibility lead. Fix what it shows (commit per fix).
- [ ] **Step 2:** Run CI's exact checks: `npm run typecheck && npm run lint && npm test -- --ci && node --test 'scripts/osm/*.test.mjs' 'scripts/research/*.test.mjs'`.
- [ ] **Step 3:** Screenshots to the `pr-screenshots` branch under `issue-46/`; ask the owner before pushing; PR body `Closes #46`, *Needs your call* listing every builder-written string (en + cs), the back-gas-only rule, the imperial tail, and the native build owed.

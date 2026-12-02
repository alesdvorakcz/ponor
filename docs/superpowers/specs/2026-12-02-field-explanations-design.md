# Field explanations (#46) — design

Issue #46, approved on the design canvas on 2026-12-02 (board `b46`, Work in progress). The issue body's
*Settled on the design canvas* section is the owner's record; this document is what a builder plans from.

## Intent

Some fields leave a diver wondering what they are, where to read them, or why fill them at all — an
average depth, a cylinder's size, a pressure. Some figures on the dive detail leave the diver wondering
where they came from — an RMV, a MOD. A **ⓘ mark** beside such a field's label opens a **sheet** that says
what the field is, where to find it and what Ponor does with it; on the dive detail the same sheet works
the computed figure out **with that dive's own numbers**. The owner's goal (from #44): *fill as little as
possible, log as much as possible* — a diver who understands a field is more likely to fill it, and one who
sees how RMV is worked out sees what would make it exact.

## Goals

- The ⓘ mark on the agreed fields (list below), on the dive form and therefore on *Fill in* (#40), which
  is the same screen in `mode="fill"`.
- The ⓘ mark on every computed row of the dive detail; pressing the row opens the worked sum.
- One sheet component, one place for the words (i18n, en + cs), one place for the arithmetic.
- Checked on an iPhone simulator, dark and light, English and Czech.
- DESIGN.md §0.6, §2.2, §9 and §10 updated.

## Non-goals

- No mark on every field. Max depth, Duration and O₂ stay bare; *Dives before Ponor* in Settings keeps
  its always-visible note and gets no mark.
- No onboarding, tips, badges, highlights or "you should fill this" anywhere (§2.4's *never nags*).
- No mark on rows of the detail that are not computed, on the site/centre pages, Stats, or Settings.
- No new data, no schema change, no server change.

## Anti-goals

- A mark that reads as colour or as a warning: it is muted ink (§0.1) and never changes with the value.
- A sheet that tells the diver to do something unasked. The one sentence that does (the assumed size) is
  inside a sheet the diver opened.
- A worked sum that can disagree with the row it explains.

## Approaches considered (decided on the canvas)

- **The mark:** A · ⓘ after the label (**picked**) — iOS's own "more about this row" sign, reads as
  pressable without a chevron or colour; B · a circled question mark (reads as "you got it wrong");
  C · one mark per group header, its sheet covering the group (three answers to find one, and two
  controls in a header row).
- **How it opens:** S · a sheet over the screen (**picked**) — the ⋯ sheet's ground, room for a worked sum
  and a scale's steps, the form does not move; I · inline text under the row (the form jumps on every
  press, and a worked sum or four steps make a long block mid-form).
- **A computed figure:** a general formula vs **this dive's own numbers (picked)**.

## What gets a mark

| Where | Field | Sheet |
|---|---|---|
| Form · Times & depth | Avg depth | lead · where · Ponor |
| Form · Times & depth | Time in | lead · where · Ponor |
| Form · Gas & cylinders | Gas (the chips' label) | lead · where · Ponor |
| Form · Gas & cylinders | Cylinder | lead · where · Ponor |
| Form · Gas & cylinders | Pressure | lead · where · Ponor |
| Form · Conditions | Visibility, Waves, Current, Surge | lead · the steps |
| Form · Equipment | Weighting | lead · the steps · Ponor |
| Detail · Date & time | Time out, Surface interval | lead · this dive's sum (+ why, note) |
| Detail · Gas & cylinders | Gas used, RMV, N₂, MOD | lead · this dive's sum (+ note) |

**On the form, only the back gas's rows carry the mark** (the first cylinder entry; for a sidemount pair,
the first side). A stage, deco or bailout cylinder's rows, and the second side's, are the same fields again
and stay bare — a technical diver's form would otherwise carry the same mark four times. *(Builder's call,
made here; say so in the PR.)*

**On the detail, every computed row carries it**, including each cylinder's own N₂ and MOD.

## The words

Approved as drawn on the board, in English and Czech. The source text is the board generator's
`words46.py` (kept outside the repo, in the main checkout's git-ignored
`.superpowers/kept/issue-46/canvas/words46.py`); the builder copies it into
`src/i18n/en.ts` and `src/i18n/cs.ts` under one new namespace, `info`, word for word. The step names of a
scale are **not** repeated there: they come from the existing option labels (`options.visibility`,
`options.waves`, `options.current`, `options.surge`, `options.weightsFeel`), so a renamed step renames
its explanation too. The sheet's headings (*Where to find it*, *What Ponor does with it*, *This dive*,
*Why it matters*, *Close*) are in the same namespace.

**Two strings name another field in italics** on the board (*Visibility distance*, *Not specified*),
and **the app gains an italic face for them** (the owner's call, 2026-12-02): Archivo 400 Italic
(`@expo-google-fonts/archivo`'s `400Regular_Italic`) joins `tokens.js`'s `fonts` as `sans-italic`, and
so the native font list, the web loader and the iOS/Android parity test. `fontFiles`' path derivation
splits a name at its first `_` only, so `Archivo_400Regular_Italic` needs it to keep the rest of the
name as the variant folder. **A new native build is owed for every device** (the face is embedded by
expo-font's config plugin), which the owner accepted. The strings carry the emphasis as `<i>…</i>`,
and one small renderer turns a string into nested `Text` runs — italic for `<i>`, nothing else
recognised, a stray tag printed as text rather than dropped. It is the only markup in the i18n files.

**Words the board did not draw** — the per-cylinder and twinset lines, MOD and N₂ on air and trimix,
a previous dive on the day before, the assumed sentence without a known country, the imperial tail,
the screen-reader labels (`info.about`, `info.howWorkedOut`, a detail row's label), a sidemount's first
pressure row titled by its side — are written by the builder in English and Czech in the board's voice
(the owner's call, 2026-12-02) and listed in the PR for review, built so a mix's name never has to
decline (cs `kyslík · Vzduch`, not `kyslík v Vzduch`). The figures in a worked sum are built in code
(below); only the words around them are i18n strings with interpolation.

## The mark — `InfoMark`

- A new component in `src/components/`. Drawn as an SVG (react-native-svg, which #6 already uses): a
  circle r 6.9 of a 16 viewBox, stroke 1.25, and an *i* (dot + stem, stroke 1.5), drawn at 17 pt in
  `fg-muted`. It never takes another colour.
- Placed **right after the label's text, 7 pt from it**, vertically centred on the label's first line.
  A label that wraps (Czech) keeps the mark after its last word's line box — the label and the mark sit
  in one row, the label shrinking.
- Its **press target is 48 × 48 pt** centred on the drawing (`hitSlop`, §0.5). The target overlaps the
  label and **never the value slot**: a row that carries a mark keeps at least 16 pt clear after it
  before its value (a text row's input starts only 12 pt after the label today, and `hitSlop` cannot
  reach past the row's own bounds). Where the label sits inside something pressable — the *Cylinder*
  row opens in place, and pressing a text row's label focuses its input — a press inside the mark's
  target is the mark's alone: it opens the sheet and neither toggles the row nor focuses the input.
- Screen reader: role button, label `info.about` ("About {{label}}" / cs equivalent), no hint.
- **One shared label component** draws *label + optional mark* for every label site the list touches,
  so the placement is one rule: `FormField`, `OptionChips` (chips and tiles), `DateTimeField`, the
  pressure row (`DiveFormGasFields`) and the cylinder row (`DiveFormGas`). Each takes an optional
  `info?: InfoKey` prop; a site without it renders exactly what it renders today.
- New style names go in `src/theme/styles.ts` (no literals): the mark's size, gap and ink.

## The sheet — `InfoSheet`

- A `Modal` (transparent, fade) like `RecordActionsSheet`: the same scrim (`recordSheetScrim`), ground
  (`sheet`) and shape (`recordSheet`), closed by pressing the scrim or *Close* (`recordSheetCancel`).
  Its body scrolls when it is taller than about 70 % of the screen (Czech, a small phone, four steps).
- **One sheet per screen**, opened through a context: the screen wraps its content in an
  `InfoSheetProvider`, and a mark (or a detail row) calls `open(content)`. The form, *Fill in* and the
  detail each mount one provider. Every screen that shows a mark mounts one, and a test pins that.
- **Content shapes** (what `open` takes):
  - *Field*: title (the field's label as the screen shows it), lead, optional `where`, optional `ponor`,
    optional `steps: {name, text}[]` with an optional `chosen` index.
  - *Computed*: title, the row's value with its `=` or `≈`, lead, the working (lines, then the result),
    optional `why`, and **notes as a list** (the twinset note and the assumed-size sentence can both
    apply; they stack, the assumed one last).
- **Typography** (from the board): title Archivo SemiBold 20; the row's value in mono 15 muted beside
  it, with the `=`/`≈` in its fixed slot; lead Archivo 15 / 21 in `fg`; headings mono 10.5 uppercase
  tracked, muted; body Archivo 15 / 21 in `fg`. A step is a pill (the chip's shape, 96 wide, 30 high)
  then its sentence in Archivo 14 / 19; the chosen step's pill is inverted (`action` / `action-fg`), the
  others `sheet-item`. Waves' steps carry their own drawing (`waves.0`…`3`, 28 pt, muted) at the end of
  the line. The working sits in a `sheet-item` card: *This dive* heading, then one line per input — the
  figure in mono 15 right-aligned in an 82 pt column, its note in mono 11.5 muted — a hairline, and the
  result in mono 15. A note under the card is mono 11.5 muted.
- Every new size, colour or spacing becomes a named style in `theme/styles.ts`; tokens only.

## The working — one module, the row's own arithmetic

A new pure module (e.g. `src/format/working.ts`) builds a computed sheet's figures from the same inputs
and the same functions the detail row uses (`derived.ts`: `timeOut`, `surfaceIntervalMin`,
`gasUsedLitres`/`usedBar`, `rmvFrom`, `mod`, `nitrogenPct`), so the sum and the row cannot disagree — a
test asserts that each sheet's result string is the row's own formatted value for a set of dives.
For each computed row:

- **Time out:** time in, duration → `10:05 + 47 min = 10:52`.
- **Surface interval:** the previous dive's surfacing (its time in + its duration, with its dive number),
  this dive's time in → `10:05 − 08:34 = 1 h 31 min`. A previous dive on the day before shows its date.
  Note: it needs the time in of both dives. *Why it matters* sentence.
- **Gas used:** with **one** cylinder counting, the board's layout: the used pressure (`140 bar`, noted
  `200 → 60 bar`), the size (`12 l`), then `140 bar × 12 l = 1680 l`; a twinset's result reads
  `140 bar × 12 l × 2 = 3360 l`, and only then the note *A twinset counts both cylinders*. With **two or
  more** counting (a sidemount pair, back gas and a stage), one line per cylinder — its litres, noted with
  its name and its own `used bar × size` — then `a + b = total`. A cylinder `gasUsedLitres` skips (no
  pressure, no size) is not listed. **To list exactly the cylinders it counts without copying its rules,
  `derived.ts` gains one export that returns the per-cylinder parts (or `null` where the total is void),
  and `gasUsedLitres` becomes its sum** — one owner for the skip/void rules; the new export joins
  `SHARED_ARITHMETIC_EXPORTS` if that list's rule calls for it. *(Builder's call, made here.)*
- **RMV:** gas used (as above, one figure — noted `140 bar × 12 l` for one cylinder, or the number of
  cylinders it sums when several count), the ambient pressure at the average depth (`avg ÷ 10 + 1`),
  the duration → `1680 ÷ 2.42 ÷ 47 = 14.8 l/min`, and the note on what 2.42 bar is.
- **MOD:** the cylinder's O₂, the ambient pressure where O₂ reaches 1.4 (`1.4 ÷ O₂`) →
  `(4.38 − 1) × 10 = 33.8 m`. On air too (the row shows MOD on air).
- **N₂:** `100 − O₂ − He = N₂ %` for that cylinder.
- **Assumed size (`≈`):** when the gas figures lean on an assumed cylinder size (#44), the sheet's value,
  the gas-used line and the result carry `≈` instead of `=`, and the note is the *assumed* sentence
  (`info.assumed`, naming the size and where it came from as the form's caption does).
- **Rounding:** intermediate figures print at the precision the app already uses for that quantity
  (`displayFigure`); the ambient pressure prints with two decimals. The result is the row's own string,
  so a rounding difference between printed inputs and result is accepted (it is what the row shows).
- **Imperial:** Ponor's arithmetic is metric (bar, litres, metres). The working shows the figures the
  sum actually uses and ends with the converted result, e.g. `1680 ÷ 2.42 ÷ 47 = 14.8 l/min ≈ 0.52 cu ft/min`,
  `… = 33.8 m ≈ 111 ft`. Converting each line would print sums that do not add up. *(Builder's call,
  made here; say so in the PR.)*
- Decimal separators follow the language (`dec`-style formatting the app already has).

## The detail rows

- `DiveDetailScreen`'s `Row` gains an optional `info` (the computed content builder). A row with it is
  a `Pressable` at the same 48 pt height, the ⓘ after its label, and pressing **anywhere on the row**
  opens the sheet. Screen reader: role button, label "{{label}}, {{value}}", hint `info.howWorkedOut`.
- The rows: Time out, Surface interval (Date & time); Gas used, RMV, and each cylinder's N₂ and MOD
  (Gas & cylinders). A row that is not drawn (the figure cannot be worked out) has no mark — nothing
  else changes on the detail.

## Behaviour details

- A scale's sheet marks the step the form currently holds; with none picked, no step is inverted.
- The sheet never edits anything and has no other action than *Close*.
- Opening a sheet while the keyboard is up dismisses the keyboard; closing it leaves focus where the
  platform puts it (no refocus).
- On web (`react-native-web`), the same `Modal` renders; no web-only work.

## Testing

- `working.ts`: a table of dives (single, twinset, sidemount, stage, assumed size, air, nitrox,
  trimix, a previous dive the day before, imperial) — each sheet's result equals the row's formatted
  value; skipped cylinders are not listed.
- `InfoMark`: renders muted, has the 48 pt target, announces "About …", calls `open`.
- `InfoSheet`: field shape, scale shape (chosen step inverted), computed shape (`=` and `≈`), *Close*
  and the scrim close it.
- Form: the marks are on exactly the listed fields (a census over the rendered form, like
  `symbolName.test`'s), not on Max depth / Duration / O₂, and only on the back gas's cylinder rows;
  *Fill in* shows the marks of the rows it asks for.
- Detail: each computed row opens its sheet with this dive's figures; a non-computed row is not
  pressable (except site/centre, as today).
- i18n: the existing en/cs parity test covers the new namespace.
- Simulator: form, *Fill in*, detail, dark and light, en and cs; a Czech label that wraps with its mark.

## DESIGN.md

- §0.6: the mark (shape, ink, placement, target), the sheet (its parts and type), and the detail's
  computed rows becoming pressable with the mark as their only cue (which answers #5 for these rows only).
- §2.2: the form's explanations — which fields, why only these, back gas only.
- §9: #46 built.
- §10: the three picks (ⓘ, sheet, the dive's own numbers), back-gas-only marks, imperial working, no
  mark on *Dives before Ponor*, and the italic face (with its native build).
- §0.2's type line: Archivo gains its 400 italic, for a field named inside running text.

## Left to the builder

File and component names; how the shared label component is factored; the provider/context shape;
the exact test files; how the working's lines are typed — as long as the behaviour above holds and the
words are the board's.

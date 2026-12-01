# A computer's profile for a dive logged by hand — design (issue #25)

The owner settled this on 2026-12-01 in conversation and approved the design canvas *Dive app design system*, page
*Work in progress*, board *A computer's profile for a dive logged by hand* (strips 1–6), picking **A** in strip 3
(a computer setting is offered as two pills). Issue #25's body records the same decisions for the public tracker.
This file adds what a builder needs beyond them.

## Intent

The owner logs a dive by hand on the boat, while it is fresh. That evening, or days later at the end of a trip, he
exports the dive from the Suunto app as JSON. Today the only thing that file can become is a **second dive**: Settings ›
Data import matches only `(import_source, import_id)`, so it never finds the hand-logged one, and because dive numbers
are computed by rank (§2.5) the duplicate renumbers every later dive.

What he wants is the file's **profile and measured facts on the dive he already logged**, keeping its number, its
place in the trip, and everything he wrote that the computer does not know. His one worry is picking the right JSON
for each dive of a day; the design answers it by showing what the file would change before it changes anything.

The better way in — downloading straight from a paired computer and reviewing a whole batch — is issue #100 on the
post-release shelf. This design should leave the merge reusable for that review's per-dive step.

## Goals

- On a dive with no profile, ⋯ offers *Add profile from a file*. One file, picked by the diver.
- An *Add profile* page shows the profile and what the file would change, and writes it on one press.
- The dive keeps its id and number, gains the profile, and carries the file's identity, so the same file cannot go on a
  second dive and a later Settings import skips it.
- Every refusal says why and writes nothing.

## Non-goals

- Matching files to dives automatically, in Settings import or anywhere else (the owner chose the dive as the way in).
- Replacing a dive's existing profile.
- Attaching several files to one dive, or one file to several dives.
- Any new import format. Suunto JSON is still the only one; the page must work for whatever importer read the file.
- Any change to the server, the sync protocol or the stored shape of a dive.

## Anti-goals (a failure even if it works)

- **A change the diver did not see.** Every value that changes a non-empty field, and every filled field, is listed on
  the page before *Add profile*. (One exception, by design: a value equal at display precision, below.)
- **A cylinder nobody carried.** A mix left set on the watch must not become a cylinder unless the diver says so.
- **A destroyed hand-logged value with no sign.** The changed row shows what the diver had.
- **A second copy of a file's dive**, through this path or through Settings import afterwards.

## Approaches considered

**Way in** (asked first; owner's call):
- *From the dive* — ⋯ › *Add profile from a file*. No match rule needed; the diver picks. **Chosen**: it is what the
  owner does today (one file at a time, in the evening), and the page is the check against a wrong pick.
- *From Settings import* — an imported dive that overlaps a hand-logged one is merged. Needs a match rule that hand-logged
  dives (every field optional but the date) cannot always support, and a wrong match would be silent. Left out.
- *Both* — more work, and the import half is what #100's guided review will do properly. Left out.

**The confirmation** (owner's pick A):
- **A · its own page**, listing changes, fills, cylinders and settings, with the profile on top. **Chosen.**
- B · the edit form prefilled with the computer's values, changed rows marked — the changes drown among forty fields and
  the profile is not on it.
- C · a sheet over the dive — too short for six changes and a curve.

**Which values win** (owner's calls): first proposed as *what the diver typed stays* (the issue's text), then as a
per-field choice; the owner settled on: **measured values win, shown and not offered; values that were only set on the
computer are offered, the computer's preselected, and can be refused even as a fill.** One default everywhere, because a
different preselection per field was confusing.

**How a setting is offered** (owner's pick A in strip 3): two pills on one line, the computer's inverted (chosen),
the diver's or *Leave empty* beside it. Turned down: one radio row per value.

## The design, as decided

### 1. The way in (board strip 1)

- The dive detail's record sheet (`RecordActionsSheet`, DiveDetailScreen.tsx) gains **Add profile from a file** above
  *Delete dive*, with the hairline its docblock reserves between them. Meta line: *a dive computer's export · Suunto
  JSON* (the importer labels, from `importerLabels()`, so a second format names itself).
- Shown **only while the dive has no live profile** (no live `dive_samples` row with a drawable series; the detail
  already reads it).
- It opens the system picker for **one** file (`pickImportFiles` gains a single-file form, or a sibling; same
  `copyToCacheDirectory`, no type filter, same `'cancelled' | 'unavailable'` sentinels).
- The file is recognised and parsed with the import registry (`importerFor` → `parse`). Then, **before any page opens**:
  - not recognised → alert *Not a dive computer export* + the importer's sentence;
  - recognised but `ImportRefusal` or a throw → alert with the import's *couldn't read* meaning;
  - parsed to **zero dives or more than one** → treated as unreadable for this path (a Suunto file holds one; a
    multi-dive format is #100's business);
  - **the file's identity is already on another live dive** → alert *This profile is already on dive #47* with the date
    and site, buttons *Show dive #47* and *OK*. Nothing is written.
- Otherwise the page opens with the parsed dive handed over in memory (see §6).

### 2. The *Add profile* page (strip 2)

A pushed route over the dive, `/dive/[id]/profile` (name is the builder's), with *‹ Cancel*, the title *Add profile*,
and a mono sub-line *Dive #131 · 29 Nov 2026 · from Suunto D5* (device name from the file, else the importer label).

From top to bottom:

1. **The profile card**, drawn by the same `DepthProfile` the detail uses, from the file's series. A file with no
   usable series still opens the page (its facts may be worth having) and simply has no card — §0.4 draws nothing
   rather than a placeholder. *(My call; the board always shows a curve.)*
2. **A notice**, only when the file's date differs from the dive's (strip 5): *This file is from 28 Nov 2026, the dive
   from 29 Nov 2026. Check it is the right file.* A `surface` card with an ink info glyph, no hue.
3. **Will change** — measured values where the dive has a value and the file's differs. Each row: the field label; the
   computer's value in ink; under it, mono 11 muted, *yours: 25 m*. **Date first** when it changes.
   **When the change moves the dive's number**, a muted line closes the group: *This makes it dive #130.* / *Tím se
   z něj stane ponor #130.* A changed date moves a dive; so does a filled or changed time, because within a day a timed
   dive sorts before an untimed one, ahead of hand order (`compareDiveOrder`, §2.5) — on a day of untimed dives,
   attaching the second dive's file first makes it #1 until the first dive gets its time too. Accepted, as the same
   edit in the form would do it; the line is there so it is never a surprise. The number is computed with the patched
   dive in the logbook (`domain/diveNumber.ts`). *(My call, from the builder check.)*
4. **Will be filled in** — measured values where the dive has none (the same number line applies when only the time is
   filled).
5. **Gas & cylinders** — one pairing row per gas in the file (§4), then, under each paired cylinder, its measured
   pressure row (as a *Will change* row, or filled) when the file has one.
6. **From the computer's settings** — with the line *The computer's value is chosen. Tap yours to keep it.* — one row per
   offered setting (§3), labelled by the cylinder when the dive has more than one (*Deco · size*).
7. A muted line: *Site, buddy, notes, gear and the rest stay as you wrote them.*
8. **Add profile**, the inverted primary button.

A group with nothing in it is not drawn. A value the file does not carry is never listed.

### 3. Measured versus set

| Comes from the file | Kind | On the page |
|---|---|---|
| date, time in | measured | Will change / filled |
| duration, max depth, average depth, water temperature | measured | Will change / filled |
| a cylinder's start and end pressure (only present with a transmitter) | measured | under its pairing row |
| the profile (series) | measured | the card; always written |
| device name (`import_device`) | identity | not listed; written |
| a cylinder's size, working pressure | set on the watch | offered |
| a gas's mix (O₂ + He, offered as one value: *Air*, *EAN32*, *Tx 18/45*) | set on the watch | offered |

- **Measured** values win. A changed value is written over the diver's; an empty field is filled. Not offered.
- **Set** values are offered as two pills: the computer's (preselected, inverted) and the diver's — or *Leave empty* when
  the dive had nothing there. Choosing the diver's keeps the dive's value untouched; *Leave empty* writes nothing.
- **Equal at display precision is equal.** Compare in the diver's units at the precision the detail draws (24.33 m and
  a typed 24.3 m are the same row: not listed). The computer's precise value is still written. *(My call: listing
  "24.3 → 24.3" would be noise, and the stored precision is the computer's.)*
- Start and end pressure are independent: whichever the file carries is measured.
- **An assumed cylinder is one unit** (#44: `withAssumption` writes size, material and working pressure together, and
  `withoutAssumedSize` clears all three). It gets **one** offer row, *Size*: the computer's pill (preselected) and an
  *assumed* pill naming the assumption (*AL80 · assumed*). Choosing the computer's drops the whole assumption — size
  and working pressure from the file (working pressure null if the file has none), `material` null, `sizeBasis` null,
  since a size from a file is a fact, as import writes it. Choosing *assumed* keeps all three and the assumption. No
  separate working-pressure row is offered for an assumed cylinder, so the two can never be split. *(My call, from the
  builder check.)*
- A size the diver marked *Not specified* (`sizeBasis: 'not_specified'`) counts as empty: offered with *Leave empty*,
  which keeps *Not specified*; choosing the computer's clears the mark. *(My call.)*
- Otherwise `material` and `configuration` are never touched — the file does not know them.
- **A twinset is not offered a size or a working pressure** (§10, #44: one entry sized per cylinder). Nothing in a
  Suunto export says whether its size is one cylinder or the pair, and writing a pair's 24 l per cylinder would double
  gas used and RMV. Its mix and the measured pressures apply as usual. *(My call, from the builder check.)*
- **A sidemount pair shares its settings** (§6: `left` and `right` share size, material and gas). Gas 1 pairs with
  `left` for its pressures; an accepted size, working pressure or mix is written to **both** sides, and the row is
  labelled for the pair (*Sidemount · size*). *(My call, from the builder check; the board labels it *Left · size*.)*

### 4. Gases and cylinders (strip 4)

A Suunto export lists the **mixes set on the computer**, not the cylinders carried (§9's M3o note; no multi-gas export
has been seen). So the pairing is a proposal, every row can be changed, and nothing is added unless the diver says so.

**Proposal** (pure, deterministic, each dive cylinder paired at most once), on the dive's tanks after `normalizeTanks`:
1. File gas 1 → the dive's back gas (`isBackGas`); on sidemount, `left`. If the dive has no cylinder at all, gas 1 →
   *Add as a new cylinder* (as the back gas). *(The no-cylinder default is my call: the dive had nothing to lose and
   the gas is the main one.)*
2. Each later gas → the first not-yet-paired stage, deco or bailout cylinder with the same O₂ and He; otherwise
   *Don't use*.

**Changing it**: tapping a pairing row opens a sheet (the record sheet's grammar): each of the dive's cylinders (with a
meta line naming the gas already paired there, *gas 1 goes here*), *Add as a new cylinder*, *Don't use* (checked when
chosen). Picking a cylinder another gas holds moves it: the other gas becomes *Don't use*. *(My call: a swap would be
cleverer and harder to read.)*

**What a pairing writes**:
- paired with a dive cylinder → that cylinder gets the gas's measured pressures, and the gas's set values (size,
  working pressure, mix) are offered against that cylinder's;
- *Add as a new cylinder* → a new tank entry appended as the importer builds one (role `back` for gas 1 when the dive
  has no back gas, otherwise `deco`; `sizeBasis` null), carrying the file's measured pressures. **Its settings are
  offered like any fill** — size, working pressure and mix each with the computer's pill preselected and *Leave empty*
  beside it — because the owner's rule is that a setting can be refused even where it only fills a gap, and this is the
  common case: a hand-logged dive whose gas group was never touched stores `tanks: []` (`finalizeTanks`), so gas 1
  becomes a new cylinder and a watch's 12 l default must still be refusable. Refusing a size leaves the new cylinder
  with no size (and no `sizeBasis`); refusing the mix leaves O₂/He null;
- *Don't use* → nothing.

A cylinder no gas is paired with, or whose gas had no transmitter, keeps the diver's pressures (strip 4, frame 3: one
transmitter on a sidemount rig; the right cylinder keeps 200 → 80, said in a muted line).

### 5. Writing it (strip 6)

On *Add profile*, in this order:

1. **Re-check the identity** (another live dive may have taken it since the page opened): refuse as in §1 if so.
2. **`updateDive`** with one patch: the measured values, the accepted settings inside `tanks`, and `importSource`,
   `importId`, `importDevice`. The dive keeps its id, `manualOrder` and every field not in the patch.
3. **`putDiveSamples`** with the file's series, when it has one.
4. Go back to the dive.

**Dive first, samples second, and #9 covers the gap.** There is no transaction (§10, #9). If step 3 fails, the dive
already carries the file's identity and has no series row, which is exactly the state Settings import's completion
writes a profile into (`importDives.ts`). The ⋯ item is offered again too (the dive still has no profile), and §1's
identity check must let **the same dive** through: a file whose identity is this dive's own only completes the profile.
The failure says *Couldn't save. Try again.* and stays on the page.

**A dive that already carries an identity** (an imported dive that came without a profile, or one this path stamped and
whose samples failed) is offered the item, but **only a file with that same identity** is accepted; another file is
refused with *This dive came from another file.* *(My call: otherwise re-importing the first file would duplicate the
dive.)*

**The same file again only completes the profile.** When the picked file's identity is this dive's own, the merge has
already happened, so the page does not run it again (that would offer the settings the diver refused, preselected,
and one press would overwrite them). It shows the profile card, the line *This file's values are already on this
dive.* / *Hodnoty z tohoto souboru už ponor má.*, and *Add profile*, which writes the samples only — the same rule as
Settings import's completion (#9: only the profile, never the dive). The board does not draw this state; it is the
page with every group empty. *(My call, from the builder check.)*

### 6. Handing the file to the page

Route params are strings. Use the module-state token registry pattern of `navigation/placePick.ts`: the detail
registers the parsed dive (`ImportedDive` + the importer's `source` + the file name) under a fresh token and pushes the
page with only the token. An unknown token (a JS reload under the page) closes the page back to the dive without
writing. The registry entry is forgotten when the page closes either way.

### 7. Settings import afterwards

`importDives.ts` looks a file's dive up by `(source, importId)` without filtering deleted rows (deliberately: a deleted
imported dive stays deleted). With this feature two rows can carry one identity — a deleted dive and the live dive the
diver attached the file to after deleting the duplicate. **The lookup must prefer the live row**: if any live dive holds
the identity, it is the match (skip, or complete its missing profile, as today); only when every holder is deleted does
the deleted-dive rule apply.

### 8. What the rest of the app does

Nothing new. The dive's detail grows the profile card and *Imported from* (§0.4, M3p); the list row grows its
sparkline; #40's missing-basics mark recomputes from the dive and goes if depth or duration arrived; Stats, numbering
and the map read the dive as they always do. A changed date, or a filled or changed time, moves the dive (and
renumbers) exactly as the same edit in the form would; the page says so beforehand (§2). The change reaches other devices as an ordinary push of the dive row and its samples row.

## Copy (en / cs)

The board holds the full wording in both languages; those are the strings. New keys at least: the sheet action and its
meta; the page title, sub-line and its *from {{device}}*; the four group names; *yours: {{value}}* / *vaše: {{value}}*;
*assumed* / *odhad*; *computer* / *počítač*; *yours* / *vaše*; *Leave empty* / *Nechat prázdné*; *Gas {{n}}* / *Plyn
{{n}}*; *transmitter* / *sonda*; *Don't use* / *Nepoužít*; *Add as a new cylinder* / *Přidat jako novou láhev*; the
pairing sheet's *goes to* / *patří k* and *gas {{n}} goes here* / *sem patří plyn {{n}}* and the two meta lines; the
settings line; the *stays* line; the one-transmitter line; the other-day notice; the new-number line; the
*already on this dive* line; *Sidemount · {{field}}*; the alerts (already on dive #n — title,
body, *Show dive #n*; another file; not an export; couldn't read; couldn't save). Czech app copy is formal (*vy*), and
the app's word is *láhev*. The owner reviews the Czech.

## Tokens and drawing

From the board: `valuePill` (36 tall, radius 999, sans 14 medium for words / mono-figures for values, a mono 11 source
word at 0.7 opacity; chosen = inverted ink, as chips); the change row (the form row, value in ink with a mono 11 muted
line under it); the notice card (`surface`, radius 12, an ink info glyph 20). The sheet action's glyph: SF
`chart.xyaxis.line` / Material `show_chart` as the built stand-in for the board's file-with-a-line glyph (add it to
`symbolName.test`'s census). No colour literals; no hue outside the profile's depth bands (§0.1).

## Tests the issue asks for

- The split (pure): measured changes and fills, display-precision equality, settings offers incl. an assumed cylinder
  as one unit, *Not specified*, no size offer on a twinset, pressures independent; the new number when time or date
  moves the dive.
- The pairing proposal (pure): back gas, sidemount left, O₂/He match in order, no match → *Don't use*, no cylinders →
  *Add*, a move frees the other gas.
- Applying choices (pure): the patch, the tanks array (paired, added with refusable settings, untouched), a sidemount
  pair's settings on both sides, an assumption dropped or kept whole.
- The writer: identity refused on another live dive; same identity on this dive writes samples only; allowed past a
  deleted holder; another identity on a stamped dive refused; dive-then-samples order; a failed samples write leaves a
  dive Settings import completes.
- Settings import: prefers the live holder over a deleted one.
- The screen: what is listed for the board's cases, the pills, the pairing sheet, the alerts.

## DESIGN.md

§0.6 (the page and the pills), §3 (the dive detail's sheet, the new page), §6 (`import_*` columns now also written by
attaching), §7 if the import lookup wording changes, §9 (built; #100 on the shelf), and §10: measured values win over
the issue's proposal; one preselection everywhere; the way in is the dive; the live holder wins the import lookup.

## Left to the builder

Names (route, files, functions), where the pure merge lives (`domain/import/` is the natural home), how the page reuses
the form's row and cluster styles, the exact display-precision comparison (reuse the detail's formatters), and the
test layout. Anything here marked *my call* may be revisited with a reason.

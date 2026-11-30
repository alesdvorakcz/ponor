# Cylinders, pressures and setups — design

Issue #44. The owner approved the board *Cylinders, pressures and setups* on the design canvas's
*Work in progress* page on 2026-11-30, after settling two calls on 2026-11-29. Issue #44's body
records every decision. This document is what a builder plans from.

## Why

The owner's aim, in his words: **fill in as little as possible, and still log as much as
possible.** Most recreational divers know their gas and their two pressures. They do not know their
cylinder's size or material, because it is whatever the shop handed them. Today's form asks for
material, size and working pressure, and gives no gas used or RMV without a size. Technical divers
can't log at all: there is one cylinder, no roles, and a sidemount pair shares one pair of
pressures. Named presets are hard to save and don't match how divers think about their gear.

## Goals

- A recreational diver types two pressures and gets gas used and RMV. The figures come from an
  **assumed** cylinder, and are marked `≈`.
- A sidemount diver logs left and right with separate pressures.
- A technical diver logs back gas plus stages, deco and bailout, each with its role, mix, size and
  pressures.
- Reusing another setup takes one tap, with nothing saved or named.
- Old `tanks` rows read correctly. The Suunto import maps to the new shape.
- Dark and light, English and Czech, checked on an iPhone simulator.
- DESIGN.md §0.6, §2.1, §2.2, §3, §6, §7, §9 and §10 say what was built.

## Non-goals

- No rebreathers. Argon for a drysuit has no role (§10, M1h).
- No different gases on the two sides of a sidemount rig. The two-entry shape can hold it later.
- No gas-switch times and no "you exceeded your MOD" warning for several gases (§10).
- The longer "how to tell your cylinder" explanations are #46. This issue only adds the one helper
  line under the size chips.

## Anti-goals

- **An assumption must never read as a fact.** That applies on the form, the detail, Stats and the
  export alike. This is §2.1's "a value that looks like data and is not", kept by the mark.
- **Opening or saving a stored dive never adds an assumption it didn't have**, and never changes
  one silently. Imported and old dives keep exactly what they hold.
- Pressures are never filled by carry-over or by a setup. They stay fresh (§2.1).

## Constraints

- §6: SI units stored; `tanks` is a JSON array, NOT NULL `'[]'`, with camelCase keys inside. It is
  a JSON interior, so new keys need no column and no server schema change. §10 store-and-flag
  applies: a value this build doesn't know is kept, never rejected.
- §7 whole-row sync. A server change ships with the build that needs it. Before release this is
  allowed (#22's rule); after it, older builds would break.
- Tokens, never colour literals (§0.2). Monochrome controls (§0.1). en + cs.
- CI's exact checks: `npm run typecheck && npm run lint && npm test -- --ci`.

## Approaches considered

**Where the new facts live.** Four options were considered:

- **(1) New keys inside each `tanks` entry.** Chosen. Roles and the assumption are per cylinder.
  The column is already JSON, so the server needs no change for this part.
- **(2) Dive-level columns,** such as `cylinder_assumed`. Rejected: the assumption is per cylinder,
  and only some cylinders can be assumed.
- **(3) A child `cylinders` table.** Rejected again for §10's reasons: never queried alone, and
  whole-row sync.
- **(4) Not storing the assumption at all, computing it at read time from the site's country.**
  Rejected: a change to the country table, or a correction to a site's country, would silently
  rewrite years of old dives' RMV.

**Presets.** Kept-with-optional-names and dropped were both offered. The owner chose to drop them
(2026-11-29).

**When nobody picks a size.** Three options were offered: a silent default, a suggestion only, or
an assumption stored and marked. The owner chose the stored, marked assumption (B, 2026-11-29).

**Looks.** The size list could be word chips or drawn tiles; the owner chose chips. Several
cylinders could be always-open cards or compact rows; the owner chose rows (2026-11-30).

**The assumption's caption.** Three options were weighed:

- **(A) The country on the form only, live, with *assumed* on the detail.** Chosen (2026-11-30).
- **(B) No country anywhere.** It is never wrong, but it loses the reason the caption changes in
  Egypt.
- **(C) The country on both, with its code stored in the cylinder.** It adds a stored key, for a
  caption the detail doesn't need.

## Data

`Tank` (domain/types.ts) gains two optional keys, and one existing value changes meaning:

```ts
interface Tank {
  role: TankRole | null;             // 'back' | 'left' | 'right' | 'stage' | 'deco' | 'bailout'
  configuration: Configuration | null; // 'single' | 'twinset' — what stands behind ONE gauge
  material: TankMaterial | null;
  sizeL: number | null;
  workingBar: number | null;
  o2Pct: number | null;
  hePct: number | null;
  startBar: number | null;
  endBar: number | null;
  sizeBasis: SizeBasis | null;       // 'assumed' | 'not_specified'; null: picked when sizeL is set, never said when null
}
```

Both new keys are **required and nullable** in the type, as every other `Tank` key is, so the form
schema's compile-time match (`TankFormFieldsMatchTank`) forces the schema to declare them. Stored
JSON may lack them; `normalizeTanks` fills `null` on read.

- **`role`.** A missing or null role reads as `back` on the first entry. On a later entry it reads
  as "a cylinder with no role", drawn *Cylinder 2*. An unknown token is kept and flagged, as §10
  rules.
- **`configuration`.** It now says what stands behind one gauge: one cylinder, or a twinset with
  twice the volume. **Sidemount is no longer a configuration.** It is two entries with the roles
  `left` and `right`, each `single`, sharing size, material and gas, each with its own pressures.
  `CONFIGURATION_VALUES` keeps `sidemount` so old rows still read.
- **Normalising old rows.** `normalizeTanks` (domain) runs on every read through `toDive`. A legacy
  entry with `configuration: 'sidemount'` becomes left + right. Both get the old entry's size, gas
  and **pressures**. That keeps the dive's gas used identical: 2 × size × Δp was the old reading,
  and size × Δp + size × Δp is the new one. The first entry with no role gets `back`. Nothing is
  written until the diver saves, and then the new shape is written. Server rows change only when a
  device pushes the saved dive. All of this is test data, so no SQL migration of `dives.tanks` is
  needed. Older builds reading the new shape ignore `role` and `sizeBasis` (JSON keys they don't
  know) and show a sidemount pair as two singles. That is accepted: only the owner runs those builds.
- **`sizeBasis`.**
  - `'assumed'`: `sizeL`, `material` and `workingBar` hold the app's assumption.
  - `'not_specified'`: the diver tapped *Not specified*, meaning "don't guess". All three are null
    and stay null.
  - Absent: the stored values are what someone chose. If they are null, nobody ever said.
- **The named cylinders** are fixed specs in one domain module (`cylinders.ts`). Each list chip
  writes its spec:

  | Chip | Size | Material | Working pressure |
  |---|---|---|---|
  | 10 l | 10 | steel | null |
  | 12 l | 12 | steel | null |
  | 15 l | 15 | steel | null |
  | AL80 | 11.1 | alu | 207 |
  | AL40 | 5.7 | alu | 207 |
  | 7 l | 7 | steel | null |

  `cylinderName(tank)` reads a stored spec back as its chip. **It matches on size and material
  only.** The size must be within ±0.05 l. For AL80 and AL40 the material must be `alu`. For the
  steel chips the material may be `steel` or null, because imports carry no material. The working
  pressure never takes part in the match.
  - Anything else is *Other* and reads as its figures, for example *11 l steel*.
  - A stored working pressure is kept, and shown wherever the cylinder is described, for example
    *12 l steel · 232 bar*.
  - Tapping a chip writes that chip's whole spec, including its working pressure (null for the
    steel chips). It is an explicit change. Tapping the chip that is already selected writes nothing.
  - Two cylinders with the same name are the same size answer. Recent setups compare them by name
    (below), so an imported 12 l and a picked 12 l steel are one setup.
- **`gear_presets` is dropped.**
  - On the device: a Drizzle migration drops the table, and the table leaves the sync lists
    (`cloud/sync.ts`, `localLogbook.ts`, `usePendingChanges`, `fakeSyncServer`, the parity tests).
  - On the server, **as #39 did**: the table, its index, its RLS block and its branches in
    `push_changes`/`pull_changes` are taken out of the existing files in place (files 2, 3 and 4),
    and the key leaves `push_changes`' table allow-list. No new migration file: the parity tests'
    SQL reader (`src/testing/migrationSql.ts`) has no `drop table`, and the fresh-project files
    should simply never create it. `supabase/README.md` gets an *Applying #44* section with the
    upgrade paste for the owner (re-run file 4, then `drop table if exists public.gear_presets`,
    in one transaction).
  - The accepted cost, the same as #39's: a build that still sends `gear_presets` is refused until
    it updates.
  - The export drops its `gearPresets` key. Account texts that list "cylinder presets" lose the
    words.

## The assumption

`assumedCylinder(country: string | null): NamedCylinder` (domain) returns **AL80** for the
rental-aluminium countries and **12 l** otherwise, including when there is no site or the site has
no country. The list is ISO alpha-2, in one exported constant so it can be corrected in one place:

- Egypt and the Red Sea: EG, SD, JO, SA
- The Caribbean: MX, BS, KY, BZ, HN, CU, DO, JM, BB, BQ, CW, AW, TC, VG, VI, PR, LC, GD, DM, AG,
  KN, VC, TT, MQ, GP
- US
- Southeast Asia: TH, ID, PH, MY
- The Maldives: MV

The tests pin it.

**Which cylinders are assumed:** only the back-gas position, which means the one back cylinder or
twinset, or both sides of a sidemount pair. Stage, deco and bailout cylinders are never assumed.

**When an assumption is made (the form):**

- **A new dive.** When a back-gas cylinder has no size and no `sizeBasis`, the form shows the
  assumption live from the paired site's country (`useDiveSite`, already read by the form). It
  follows site changes while the form is open. Save stores it with `sizeBasis: 'assumed'` **only
  when that cylinder has a pressure** (start or end), because only then does the assumption
  compute anything. Without a pressure, the size saves as null with no basis ("never said"), and the
  next dive assumes again.
- **The defaults alone record nothing.** A cylinder holding only the form's defaults (Air and an
  assumed size) is not a recorded cylinder. An untouched gas group saves no cylinder, as today
  (`isRecordedTank`). So a dive logged without any gas information never shows *Gas Air* or a MOD
  on its detail.
- **A stored dive** keeps whatever it holds. A stored `'assumed'` cylinder still follows a change of
  the dive's site in edit mode, because it is still only an assumption. A stored null size with no
  basis is never assumed into: old and imported dives stay as they were.
- **Tapping a size chip** writes the spec and removes `sizeBasis`, making it a fact. Tapping *Not
  specified* writes nulls with `'not_specified'`. Tapping *Other* opens size, material and working
  pressure, writes what is typed and removes `sizeBasis`.

**Carry-over** (`carryOverFrom`) keeps today's rule (all tanks, minus pressures) with one addition.
An `'assumed'` cylinder carries **without** its assumed spec or its basis, so the next dive assumes
again from its own site. A picked spec and `'not_specified'` carry as they are.

**Computing.** `derived.ts` is unchanged in its arithmetic. It already sums every cylinder with a
size, and an assumed size is a size. One new reader, `usesAssumedSize(tanks)`, says whether any
cylinder that contributed to gas used was assumed. Every screen that shows gas used or RMV puts
`≈` in the computed slot when it does, and `=` otherwise. *Not specified* contributes nothing, so
with nothing else the figures are absent, not zero.

## The form (`DiveFormScreen`)

The board's frames are the spec. In summary:

- **`useFieldArray` on `tanks`.** The `tanks.0.*` bindings go, and so does `FORM_GROUPS.gas`'s
  path list (its paths become `tanks`).
- **Top of the group: *Recent setups*** (below). Then the back gas.
- **Gas.** Chips for *Air · Nitrox · Trimix*. Air writes `o2Pct 21` and `hePct null`. Nitrox shows
  O₂ and leaves it empty when switched to, because a nitrox diver always knows the analysed mix.
  Trimix shows O₂ and He. The selected chip is read from the stored values: He > 0 is Trimix, O₂ 21
  with no He is Air, any other O₂ is Nitrox, and null O₂ selects nothing. **A new dive with nothing
  carried starts on Air.**
- **The cylinder row.** A summary such as *≈ 12 l steel*, with the caption *usual in Croatia* in
  muted ink, or *12 l steel*, or *Not specified*. It has the disclosure chevron (§0.6) and opens:
  - Configuration tiles (#6's): Single · Twinset · Sidemount.
  - Size chips for the back gas: *Not specified* · 10 l · 12 l · 15 l · AL80 · *Other*. With
    twinset or sidemount the labels read *2 × 12 l*. The assumed chip has the dashed outline, and a
    helper line follows while it is assumed.
- **The caption names the country, live, on the form only** (the owner's pick, 2026-11-30).
  - The country is the paired site's, named by `countryName(code, locale)`. It reads a generated
    en + cs table, `src/i18n/countryNames.ts`, made once from CLDR by a kept script that uses
    Node's `Intl.DisplayNames`. Hermes has no `Intl.DisplayNames`.
  - The table holds names in the nominative only, so the Czech caption is worded to take one:
    *obvyklá v zemi Chorvatsko* (English *usual in Croatia*). The board drew *obvyklá v
    Chorvatsku*, which would need a locative for every country.
  - With no site, or a site with no country, the caption reads *the usual size* / *obvyklý
    objem*.
  - **The detail never names a country.** It says only *assumed*, so nothing about the
    assumption's origin is stored, and a site's corrected country can never contradict a stored
    cylinder.
- **Pressure.** One row with two slots, start → end, labelled *Pressure*. With sidemount there are
  two rows, *Left* and *Right*. Each slot is its own input with its own accessibility label
  (*Start pressure*, *End pressure*, *Left start pressure* …).
- **Stage, deco and bailout.** Each extra cylinder is a compact block: a role label, a summary line
  (*AL40 · EAN50*) and its pressure row. Tapping the line opens role chips (Stage · Deco · Bailout),
  gas chips with O₂/He, the stage size chips (*Not specified* · AL40 · AL80 · 7 l · *Other*) and
  *Remove*. **+ Add cylinder** sits at the foot of the group. A new extra cylinder opens with *Deco*
  preselected and its pressures focused.
- **Gone:** `PresetChips`, `ControlledPresetCapture`, `savePreset` and `applyPreset`, plus the
  preset hooks.

## Recent setups

`recentSetups(dives, current): Setup[]` (domain) builds the list.

- **A setup is the list of cylinders with their role, configuration, size name (`cylinderName`,
  picked sizes only) and gas.** Pressures, assumed sizes and `not_specified` are left out of a
  setup's identity.
- It is built from **logged** dives (not planned ones), counted by how many dives used it. Ties go
  to the most recent.
- It leaves out:
  - the setup equal to the form's current one;
  - a setup equal to the blank default (one back cylinder, Air, no picked size).
- It returns at most **three**.
- A chip's text is the back gas's size and mix, then each extra cylinder's mix and role:
  *12 l · Air*, *AL80 · EAN32*, *2 × 12 l · EAN50 deco*. The sizes use the same names as the chips.
  The mixes use the detail's names: Air, EAN32, Trimix 21/35, O₂.
- **Applying a setup** replaces the cylinders with the setup's: roles, configuration, picked sizes
  and gases. The rest of its behaviour follows today's `applyPreset`:
  - **Typed pressures survive the tap.** A pressure stays with the cylinder of the same role: back
    to back, left to left, right to right. Extra cylinders pair in order within the same role.
    *(Changed in the pull request's review: the back gas is one pool whatever its rig, so a
    single's readings go to the left side of a sidemount pair and back.)*
  - A cylinder the setup removes leaves with its pressures. The diver changed the rig, and the form
    shows it.
  - A back gas with no picked size is assumed by the rule above. On a stored dive, that means only
    when its back gas was already assumed.
  - The carried mark is dropped from what the setup wrote, as `applyPreset` does today.
  - The row is offered in edit mode too, as presets are today.
- The row is absent with no setups, so the first dive shows nothing.

## The dive detail

- **One cylinder:**
  - *Gas used* and *RMV*, with `≈` or `=`;
  - *Cylinder*: *≈ 12 l steel* captioned *assumed*, or *12 l steel*, or *Not specified* in muted
    ink;
  - *Gas*;
  - *MOD* (`=`);
  - *Pressure* *210 → 60 bar*.

  This replaces today's per-field rows (Material, Configuration, Size, Working pressure, O₂, He,
  N₂, MOD, Start, End, Used) with the canvas's compact cluster. A stored working pressure shows
  wherever the cylinder is described (*12 l steel · 232 bar*), except a named cylinder at its own
  spec's pressure, which reads by its name (*AL80*). *(Changed in the build: this line first said
  the working pressure shows only for an Other cylinder, which contradicted the Data section's
  "kept, and shown wherever the cylinder is described".)* N₂ (`=`) shows wherever it is
  computed, air included, as today. *(Changed in the build: this line first said "for nitrox and
  trimix", which contradicted its own "as today" — before #44 the row showed wherever N₂ has a
  figure, air's 79 % included. Changed again on the pull request, the owner's call: N₂ shows for
  nitrox and trimix and not on air.)* *Used* goes; the start → end pair says it.
- **Sidemount:** *Cylinders* reads *2 × AL80 · Sidemount*, followed by *Left* and *Right* pressure
  rows.
- **Several cylinders:** the totals first, then one small cluster per cylinder, headed by its role
  (*Back gas*, *Deco* …). Each cluster has Cylinder, Gas, MOD and Pressure.

## Stats, export and import

- **Stats.** The RMV figure is an average over a window. It takes `≈` when any dive in its window
  used an assumed size. The sparkline is unchanged. This is the one mark on the Stats screen,
  whose docblock says no row there carries `=`: `≈` is not "computed", it is "estimated", and
  hiding it would let an assumption read as a fact. *(Changed on the pull request, the owner's
  call: Stats wears no `≈`; each dive behind the figure says it on its own detail.)*
- **CSV export.** Per cylinder, `cylinder_N_role` and `cylinder_N_size_basis` are added beside the
  existing columns. The JSON export carries `tanks` as stored, so it holds the new keys already.
- **Suunto import.**
  - The first gas becomes `back` and every further gas `deco`.
  - A size from the file is a fact: it gets no `sizeBasis`.
  - An import with no size has no basis, and is never assumed (anti-goal).
  - DESIGN.md §9's multi-gas note stays "unverified, no file".

## DESIGN.md

- **§0.6:** the `≈` mark beside `=`; the pressure row with two slots; the assumed chip outline; the
  compact cylinder rows and the per-cylinder detail cluster.
- **§2.1:** cylinders in the carried half without an assumed spec; **Cylinder presets replaced by
  Recent setups**; the assumption rule.
- **§2.2:** what *Gas & cylinders* holds.
- **§3:** Settings without *Cylinder presets*.
- **§6:** the `tanks` shape (`role`, `sizeBasis`, sidemount as two entries); `gear_presets` removed;
  *Computed* gains "from an assumed size".
- **§7:** the synced-table list.
- **§9:** #44 done.
- **§10:** the decisions and approaches above. This supersedes M1e's preset entries and M1h's "count
  is derived from configuration" for sidemount.

## Left to the builder

- Component structure and names, the field-array mechanics, and how the summary row's state is
  derived.
- Exact strings in en and cs, starting from the board's.
- Token names for the new values. The board's "New values to tokenise" lists them.
- Test layout. Every rule above gets a test that can fail: the assumption table, normalising,
  carry-over of an assumed spec, recent-setup identity and order, the `≈`/`=` choice, and the
  migration drop.
- How the Supabase SQL is split between the fresh-project files and the README upgrade lines,
  following #39's precedent.

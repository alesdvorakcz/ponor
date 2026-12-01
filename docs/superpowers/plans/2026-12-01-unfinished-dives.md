# Unfinished dives Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Planned dives go; a dive missing its basics carries a tag on the Dives list and a card on its page, and a *Fill in* page asks for exactly what is missing (issue #40).

**Architecture:** One pure module, `src/domain/unfinished.ts`, decides what a dive is missing from the dive, the logbook and today's date — computed, never stored. Every filter on `status === 'logged'` goes, then the `status` field leaves the domain type (the column stays in SQLite and on the server, always written `'logged'`). *Fill in* is a third mode of `DiveFormScreen`, so it shares the form's state, rows and save path.

**Tech Stack:** Expo SDK 58, TypeScript, expo-router, react-hook-form + Zod, expo-sqlite + Drizzle, i18next (en + cs), Jest + React Native Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-01-unfinished-dives-design.md` (approved 2026-12-01). Read it first; this plan argues from it. The approved board is *Unfinished dives* on the design canvas's *Work in progress* page (strips 1–4).

**Setup:** the worktree is `.claude/worktrees/issue-40-unfinished-dives` on branch `issue-40-unfinished-dives`. Run `npm ci` there once. Every task ends green on CI's own checks: `npm run typecheck && npm run lint && npm test -- --ci`.

## Global Constraints

- Colour is depth and nothing else (DESIGN.md §0.1): the tag, the card and the pencil use `fg` / `fgMuted` / `surface` only. No colour literals — styles come from `src/theme/styles.ts` tokens (§0.2, §4.1).
- The basics, in this order: `site`, `maxDepth`, `duration`, `startPressure`, `endPressure`. Site and max depth are always asked; duration and the pressures only when usual.
- Usual = filled on at least half (`filled * 2 >= n`) of the reference set: the 10 most recent dives dated on or before today, other than the dive judged, in `compareDiveOrder` order newest first. Empty reference set → usual.
- Window: dive `date` ≥ today − 30 days (local calendar dates, inclusive); dates ahead are inside; outside it nothing is missing.
- Words, en / cs. List sentence: `Missing: {{list}}` / `Chybí: {{list}}`, short words joined by `, ` — site/lokalita, depth/hloubka, duration/doba, start pressure/počáteční tlak, end pressure/konečný tlak; both pressures → pressures/tlaky. Card title: `Fill in what’s missing` / `Doplnit, co chybí`; card line: long words joined by ` · ` — site/lokalita, max depth/max. hloubka, duration/doba, start pressure/počáteční tlak, end pressure/konečný tlak, both → pressures/tlaky. Page: `Fill in dive #{{number}}` / `Doplnit ponor #{{number}}`; clusters `Missing` / `Chybí` and `You usually add` / `Obvykle vyplňujete`; `Open the full form` / `Otevřít celý formulář` with `every field of this dive` / `všechna pole tohoto ponoru`; save `Save dive` / `Uložit ponor` (existing `form.saveDive`).
- The pencil is a platform symbol: `{ ios: 'pencil', android: 'edit' }`, 14 on the tag, 22 on the card, ink `fg`. Pin it in `symbolName.test.tsx` like every other `PlatformSymbol`.
- The `status` column stays (schema, sync, server untouched). Every insert and every update writes `'logged'`; nothing reads it.
- Issues, PRs and commits are public: invented demo data only, no artifact links.

## Review Focus

1. **Local midnight and far time zones.** "Today" is the device's local calendar date (`todayCalendarDate()`), never a UTC slice; a dive dated tomorrow in UTC+14 is "ahead", not outside. Pinned in Task 1 (pure, `today` passed in) and by a `*.utc-plus-14.test.ts` sibling for the list (Task 4).
2. **Malformed rows from another client.** `tanks` empty, holding only a stage, or holding junk; `siteName` blank or whitespace; numbers that are `null`. The rule must answer, never throw. Pinned in Task 1.
3. **A `planned` row arriving by sync from an older build** after this ships: numbered, in its trip, counted, mapped, tagged if it misses basics. Pinned in Task 7.
4. **Typing on *Fill in* that completes a basic.** The row must stay until the page closes; a save with some basics still empty keeps the tag. Pinned in Task 6.
5. **A future-dated dive** (written ahead): numbered and counted in the title line, but never "the last dive" for carry-over, Stats' days-since, sites or countries visited, and never in the "usually fills" reference set. Pinned in Tasks 1, 2 and 3.

---

### Task 1: The rule — `src/domain/unfinished.ts`

**Files:**
- Create: `src/domain/unfinished.ts`
- Test: `src/domain/unfinished.test.ts`

**Interfaces:**
- Consumes: `isBackGas(tank, index)` (`domain/cylinders.ts`), `compareDiveOrder` (`domain/diveNumber.ts`), `daysBetweenCalendarDates` / `isCalendarDate` (`domain/datetime.ts`), `Dive` (`domain/types.ts`).
- Produces:
  - `export type Basic = 'site' | 'maxDepth' | 'duration' | 'startPressure' | 'endPressure'`
  - `export const BASICS: readonly Basic[]` (that order)
  - `export type UsualExtra = 'avgDepthM' | 'timeIn' | 'weather' | 'waterTempC' | 'airTempC' | 'visibility' | 'visibilityM' | 'waves' | 'current' | 'surge' | 'weightsFeel' | 'title' | 'notes' | 'rating'`
  - `export const USUAL_EXTRAS: readonly UsualExtra[]` (that order — the form's `FORM_FIELD_ORDER`)
  - `export type UnfinishedDive = DiveOrdering & Pick<Dive, 'siteId' | 'siteName' | 'maxDepthM' | 'durationMin' | 'tanks' | UsualExtra>` — `DiveOrdering` from `diveNumber.ts`, so `compareDiveOrder` takes it as is; the module never reads `status` (it leaves `DiveOrdering` in Task 7).
  - `export function missingBasics(dive: UnfinishedDive, dives: readonly UnfinishedDive[], today: string): Basic[]`
  - `export function usualExtras(dive: UnfinishedDive, dives: readonly UnfinishedDive[], today: string): UsualExtra[]` — extras empty on the dive and usual; ignores the window (the page asks them only when opened).
  - `export function missingBasicsById(dives: readonly UnfinishedDive[], today: string): ReadonlyMap<string, readonly Basic[]>` — only dives with a non-empty list; one pass for the list screen.

- [ ] **Step 1: Write the failing tests** in `src/domain/unfinished.test.ts`, building dives with `diveFixture` overrides and `today = '2026-12-01'`:
  - `site and max depth are asked with no history` — a lone dive with no site, no depth → `['site', 'maxDepth', 'duration', 'startPressure', 'endPressure']`.
  - `a site name without an id is a site` — `siteName: 'Kotelna', siteId: null` → no `'site'`; `siteName: '  '` → `'site'`.
  - `site and max depth ignore habit` — ten earlier dives all without site or depth, then seven more site-less dives on one trip: every one of the seven is missing `'site'` and `'maxDepth'`.
  - `duration and pressures follow habit` — reference of 10 with end pressure on 5 → asked; on 4 → not asked; diver who never records pressures → never `startPressure`/`endPressure`.
  - `usual at exactly half with fewer dives` — 3 reference dives, 2 with duration → asked (`2*2 >= 3`); 1 of 3 → not.
  - `the dive is not in its own reference set` and `future-dated dives are not in the reference set` (eleven dives where the newest is dated 2026-12-05 and empty).
  - `back gas only, sidemount any side` — only a `stage` tank → both pressures missing; sidemount `left` with both pressures and `right` with none → `startPressure`, `endPressure`; for habit, a dive with one side filled counts as not filled.
  - `the window` — dated 2026-11-01 (30 days) → asked; 2026-10-31 → `[]`; 2027-01-10 (ahead) → asked.
  - `garbage answers, never throws` — `tanks: []`, `tanks: [null]`-like junk cast through `unknown`, `date: 'nonsense'` → no throw; an unreadable date is outside the window (`[]`).
  - `usualExtras` — order follows `USUAL_EXTRAS`; a filled field is never returned; `title: '   '` counts as empty.
  - `missingBasicsById` — returns only unfinished ids and equals `missingBasics` per dive.
- [ ] **Step 2: Run** `npx jest src/domain/unfinished.test.ts` — FAIL (module not found).
- [ ] **Step 3: Implement** `src/domain/unfinished.ts`. Reference set: take `dives` sorted newest-first by `compareDiveOrder` (reverse), keep those with a readable date `<= today`, drop the judged id, first 10. "Filled": not `null`/`undefined`, and a string must be non-blank after trim. Pressures over back-gas tanks (`isBackGas`): missing when any back-gas tank lacks it or there is none; filled (for habit) only when there is at least one and all have it. Docblock names the spec and §4.1 ownership.
- [ ] **Step 4: Run** `npx jest src/domain/unfinished.test.ts` — PASS; then `npm run typecheck`.
- [ ] **Step 5: Commit** — `git add src/domain/unfinished.ts src/domain/unfinished.test.ts && git commit -m "Unfinished dives: the rule for what a dive is missing (#40)"`

### Task 2: Every dive counts

Stop every filter on `status === 'logged'` outside the three screens (they change in Tasks 3–6). The `status` field still exists on the type until Task 7; nothing here may read it.

**Files:**
- Modify: `src/domain/diveNumber.ts` (`assignDiveNumbers` numbers every dive), `src/domain/logbookStats.ts` (`logbookStats` counts every dive; `sitesVisited`, `countriesVisited`, `currency` and `rmvTrend` skip dives dated after `today` — add a `today: string` parameter where a function has none, and pass `todayCalendarDate()` from `StatsScreen`), `src/domain/mapSites.ts` (`groupDivesByPlace`, `waterTempRange`), `src/domain/catalogueDives.ts`, `src/domain/siteDives.ts`, `src/domain/centerDives.ts` (drop `status` from the pair types), `src/domain/suggest.ts` (`historyOf`), `src/domain/setups.ts` (`rankSetups`), `src/domain/gear.ts` (`countGearUse(rows: readonly { gear: unknown }[])`, `GearUse = { dives: number }`), `src/db/gearItems.ts` (`gearUseRowsQuery` selects `gear` only), `src/screens/GearItemScreen.tsx` (no `plannedToo`; *Delete item* when `dives === 0`), `src/domain/mapFocus.ts` and its caller in `DiveDetailScreen.tsx:615` (a dive always focuses as a dive), `src/screens/StatsScreen.tsx` (`onlyPlannedMessage` and its branch go), `src/i18n/en.ts` + `cs.ts` (remove `gear.plannedToo_*`, `stats.onlyPlanned`; reword the `stats` empty text that explains plans).
- Test: the matching `*.test.ts(x)` beside each file.

**Interfaces:**
- Consumes: nothing from Task 1.
- Produces: `assignDiveNumbers(dives, divesBefore)` unchanged signature, numbering every dive; `countGearUse(rows: readonly { gear: unknown }[]): Map<string, GearUse>` with `GearUse = { dives: number }`; the Stats functions' new `today` parameter.

- [ ] **Step 1: Turn the planned-dive tests around.** Every test asserting that a `planned` dive is left out now asserts it is counted (numbered, in Stats' count/time/deepest, on the map, in site and centre lists, in suggestions, in setups, in gear counts). Add: `a dive dated after today is numbered and counted in the title figures but not in days-since, sites or countries visited, or RMV`.
- [ ] **Step 2: Run** `npx jest src/domain src/db/gearItems src/screens/GearItemScreen src/screens/StatsScreen` — the turned tests FAIL.
- [ ] **Step 3: Remove each filter**; add the `today` guards in `logbookStats.ts` with `daysBetweenCalendarDates`-style comparison on normalised dates; update docblocks that cite §2.4's planned exclusion.
- [ ] **Step 4: Run** `npm run typecheck && npm run lint && npm test -- --ci` — PASS.
- [ ] **Step 5: Commit** — `git commit -am "Every dive counts: numbers, Stats, map, places, suggestions, setups and gear (#40)"`

### Task 3: The form without a status

**Files:**
- Modify: `src/screens/DiveFormScreen.tsx` (delete `StatusControl`, `chosenStatus`, the `openAs` / `initialStatus` plumbing, `headingFor`'s plan branches → `New dive` / `Edit dive`, `saveLabelFor` → always `form.saveDive`; remove `'status'` from `OFF_FORM_FIELDS`; `carryOverSource` → the first dive in `useDives()`'s newest-first order whose date is on or before `todayCalendarDate()`), `src/domain/diveFormSchema.ts` (drop `status` / `optionalStatus`), `src/domain/carryOver.ts` (`NOT_CARRIED_OR_BLANKED` loses `'status'`), `src/navigation/editDiveLink.ts` (keep `editDiveHref`; add `fillDiveHref`; `completeDiveHref` and `openAsStatus` stay until their last callers go in Tasks 4–5, and the form no longer reads the param), `src/app/dive/[id]/edit.tsx` (no `initialStatus`), `src/theme/styles.ts` (delete `formStatus*`), i18n (remove `form.headingNewPlan`, `form.headingEditPlan`, `form.savePlan`, `form.plannedDive`).
- Test: `src/screens/DiveFormScreen.test.tsx`, `src/domain/diveFormSchema.test.ts`, `src/domain/carryOver.test.ts`, `src/navigation/editDiveLink.test.ts`.

**Interfaces:**
- Produces: `export interface FillDiveHref { pathname: '/dive/[id]/fill'; params: { id: string } }` and `export function fillDiveHref(id: string): FillDiveHref` in `editDiveLink.ts`. `DiveFormScreen`'s props lose `initialStatus`.

- [ ] **Step 1: Write the failing tests** — `the form has no status control` (no element labelled *Planned dive*; heading reads *New dive* / *Edit dive*); `carry-over skips a dive dated after today` (dives: one dated 2026-12-05 with buddy *A*, one dated 2026-11-30 with buddy *B*, today 2026-12-01 → the new form carries *B* and *Carried from #N* names the 30 Nov dive); `fillDiveHref builds /dive/[id]/fill`; drop the form's tests for the chip, plan headings and arriving with `openAs`.
- [ ] **Step 2: Run** `npx jest src/screens/DiveFormScreen.test.tsx src/navigation src/domain/diveFormSchema.test.ts src/domain/carryOver.test.ts` — FAIL.
- [ ] **Step 3: Implement** the deletions and the carry-over rule above.
- [ ] **Step 4: Run** `npm run typecheck && npm run lint && npm test -- --ci` — PASS (the Dives list and detail still compile: they keep their own status reads and `completeDiveHref` until Tasks 4–5).
- [ ] **Step 5: Commit** — `git commit -am "Dive form: no Logged/Planned chip, carry over from the newest dive dated today or earlier (#40)"`

### Task 4: The Dives list and the missing tag

**Files:**
- Create: `src/components/MissingTag.tsx` (exports `FILL_IN_GLYPH: PlatformSymbol = { ios: 'pencil', android: 'edit' }` and `MissingTag`), `src/format/unfinished.ts` (the words)
- Modify: `src/components/DiveRow.tsx` (prop `missing?: readonly Basic[]`; renders `MissingTag` under its lines when non-empty; appends the sentence to `accessibilityLabelFor`; the number label renders only with a number — the `dives.planned` fallback goes), `src/screens/DivesScreen.tsx` (no `splitPlanned`, no *Up next* section, no *Complete dive* pill or `completeDive`; `datedByContext` always for rows inside a trip; computes `missingBasicsById(dives, todayCalendarDate())` once per render of the dive list and passes `missing` to each row), `src/components/TripHeader.tsx` (drop the `upNext` variant), `src/theme/styles.ts` (add `diveMissingTag`, `diveMissingTagText`; delete `plannedActions*`), i18n (add `unfinished.*`; remove `dives.upNext`, `dives.planned`, `dives.completeDiveFor`), `src/components/symbolName.test.tsx` (pin `FILL_IN_GLYPH` → `edit`).
- Test: `src/components/MissingTag.test.tsx`, `src/format/unfinished.test.ts`, `src/components/DiveRow.test.tsx`, `src/screens/DivesScreen.test.tsx`, new `src/screens/DivesScreen.utc-plus-14.test.tsx`.

**Interfaces:**
- Consumes: `Basic`, `missingBasicsById` (Task 1).
- Produces: `export function missingSentence(missing: readonly Basic[]): string` (short words, `Missing: …`) and `export function missingLine(missing: readonly Basic[]): string` (long words joined ` · `) in `src/format/unfinished.ts`; `FILL_IN_GLYPH` for Task 5.

Tag style (`diveMissingTag` / `diveMissingTagText`): a row (`flexDirection: 'row'`, `alignSelf: 'flex-start'`, `alignItems: 'center'`, `gap: 6`), `backgroundColor: theme.surface`, `borderRadius: 6`, padding 5 / 10 / 5 / 8, `marginTop: 3`; text `fonts['mono-medium']` (or the mono medium face the sheet already names) 11.5 / 16 in `theme.fg`. The glyph is a `SymbolView` at 14 tinted `fg`.

- [ ] **Step 1: Write the failing tests** — `missingSentence`: `['site']` → `Missing: site` / `Chybí: lokalita`; `['maxDepth','duration','endPressure']` → `Missing: depth, duration, end pressure`; both pressures → `…, pressures`. `missingLine`: `['maxDepth','duration','endPressure']` → `max depth · duration · end pressure`. `DiveRow` with `missing={['site']}` shows the tag text and its label includes it; without `missing` no tag. `DivesScreen`: no *Up next* header; a dive with no site dated today shows *Missing: site* inside its trip with its number; a complete dive, a dive dated 2026-10-01, and a dive missing only end pressure from a diver who never records it show no tag. utc-plus-14 sibling: a dive dated the device's local tomorrow is tagged (ahead), not dropped.
- [ ] **Step 2: Run** `npx jest src/format/unfinished src/components/MissingTag src/components/DiveRow src/screens/DivesScreen src/components/symbolName` — FAIL.
- [ ] **Step 3: Implement** the words, the tag, the row prop and the list changes.
- [ ] **Step 4: Run** `npm run typecheck && npm run lint && npm test -- --ci` — PASS.
- [ ] **Step 5: Commit** — `git commit -am "Dives list: unfinished dives carry a missing tag; Up next goes (#40)"`

### Task 5: The dive detail card

**Files:**
- Create: `src/components/FillInCard.tsx` (`FillInCard({ styles, scheme, missing, onPress })`, `MapCard`'s grammar: `FILL_IN_GLYPH` at 22 tinted `fg`, title `unfinished.cardTitle`, meta `missingLine(missing)`)
- Modify: `src/screens/DiveDetailScreen.tsx` (render `FillInCard` first in `detailContent`, above `MapCard`, when `missingBasics(dive, dives, todayCalendarDate())` is non-empty, pushing `fillDiveHref(dive.id)`; delete `CompleteButton`, the *Status* row, `detail.plannedDiveTitle` (the sheet always says `DIVE #N`), `splitPlanned` — number from `assignDiveNumbers` over every dive), `src/theme/styles.ts` (`detailFillCard*` aliasing `placeCard*`; delete `detailComplete*`), i18n (add `unfinished.cardTitle`; remove `detail.plannedDiveTitle`, `dives.completeDive`, `field.status`, `vocabulary.diveStatus`), `src/format/display.ts` (delete `formatDiveStatus` once unused), `src/navigation/editDiveLink.ts` (delete `completeDiveHref`, `openAsStatus`, `OPEN_AS_PARAM` and the `openAs` param with their tests — this task removes their last caller).
- Test: `src/components/FillInCard.test.tsx`, `src/screens/DiveDetailScreen.test.tsx`, `src/navigation/editDiveLink.test.ts`.

**Interfaces:**
- Consumes: `missingBasics` (Task 1), `missingLine`, `FILL_IN_GLYPH` (Task 4), `fillDiveHref` (Task 3).

- [ ] **Step 1: Write the failing tests** — a dive with no site shows *Fill in what’s missing* with *site*, above no map card; a dive with a site and no depth shows the card above *Show on map* with *max depth · duration · end pressure* (habit permitting); pressing it pushes `/dive/[id]/fill`; a complete dive has no card; no *Complete dive*, no *Status* row; the ⋯ sheet header reads `DIVE #N` for every dive. The card is a button whose label carries both lines.
- [ ] **Step 2: Run** `npx jest src/components/FillInCard src/screens/DiveDetailScreen` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm run typecheck && npm run lint && npm test -- --ci` — PASS.
- [ ] **Step 5: Commit** — `git commit -am "Dive detail: Fill in what's missing card in place of Complete dive (#40)"`

### Task 6: *Fill in* — `mode="fill"`

**Files:**
- Create: `src/app/dive/[id]/fill.tsx` (thin route like `edit.tsx`: `<DiveFormScreen mode="fill" diveId={id} />`)
- Modify: `src/screens/DiveFormScreen.tsx` (mode `'create' | 'edit' | 'fill'`; fill behaves as edit for loading, seeding, carry-over (none), save and leaving; layout below), `src/screens/DiveFormGas.tsx` (export what the fill layout needs: `PressurePairRow` use per back-gas tank, and the back-gas *Cylinder* row), i18n (`unfinished.fillHeading`, `unfinished.clusterMissing`, `unfinished.clusterUsual`, `unfinished.fullForm`, `unfinished.fullFormNote`), `src/theme/styles.ts` (reuse `detailClusterTitle`-style cluster labels for the two clusters; add only what the board's rows need).
- Test: `src/screens/DiveFormScreen.fill.test.tsx`.

**Interfaces:**
- Consumes: `missingBasics`, `usualExtras` (Task 1), `fillDiveHref` (Task 3).
- Produces: nothing later tasks use.

Fill layout, decided:
- **The ask list is fixed once**, when the dives read has resolved: `{ basics: missingBasics(…), extras: usualExtras(…) }` in a `useState` set once (a ref-guarded effect), never recomputed while the page is open.
- Nothing to ask → render the full edit layout from the start.
- Head: `‹ Cancel`, `Fill in dive #N`, then a muted mono line — `formatDiveDate(date)`, `timeIn`, `centerName`, then the site label when there is a site, else the depth when there is one — joined by `METADATA_SEPARATOR`, parts that are `null` left out.
- Cluster *Missing*: `site` → the form's `ControlledPlaceField` for `siteName`; `maxDepth` / `duration` → the form's own `ControlledTextField`s; pressures → one `PressurePairRow` per back-gas tank lacking a start or end (both slots shown; a filled one keeps its value).
- **Rows a site pick changed** (#53's `siteDefaultFills` paths — `waterBody`, `salinity`, `entry` — and a back-gas size #44 assumed) are added under the site row with the form's own controls and captions, in that order, from the moment the pick lands. Track them in a `Set` filled where `siteDefaultFills` and the assumption write; never remove from it.
- Cluster *You usually add*: each extra with the form's own control, in `USUAL_EXTRAS` order; no cluster when empty.
- Then a text row *Open the full form* / muted *every field of this dive*: sets a `layout` state from `'fill'` to `'full'`, which renders the edit layout over the same form state, heading *Edit dive*.
- Footer: the form's own save, `Save dive`, through `onValid` exactly as edit.

- [ ] **Step 1: Write the failing tests** in `DiveFormScreen.fill.test.tsx` — (a) a dive with no site and a habit of filling avg depth and rating: shows *Fill in dive #N*, cluster *Missing* with *Site* only, cluster *You usually add* with *Avg depth* then *Rating*, and no *Max depth*; (b) a dive with a site, start 200 bar, no depth/duration/end: *Max depth*, *Duration*, the pressure row with 200 kept; typing a max depth keeps the row; (c) saving with duration still empty writes the depth and leaves the dive tagged (`missingBasics` still `['duration', …]`); (d) *Open the full form* shows every group and keeps the typed depth; (e) picking a site that sets the water body adds the *Water body* row under *Site*; (f) a dive with nothing to ask opens the full form; (g) an unknown id shows the edit mode's not-found state.
- [ ] **Step 2: Run** `npx jest src/screens/DiveFormScreen.fill.test.tsx` — FAIL.
- [ ] **Step 3: Implement** the mode and the layout above. Keep the existing edit tests green; the return key walks the fill rows top to bottom (`FocusChain`).
- [ ] **Step 4: Run** `npm run typecheck && npm run lint && npm test -- --ci` — PASS.
- [ ] **Step 5: Commit** — `git commit -am "Fill in: a page that asks only for what a dive is missing (#40)"`

### Task 7: `status` leaves the domain

**Files:**
- Modify: `src/domain/types.ts` (delete `DiveStatus` and `Dive.status`), `src/db/schema.ts` (`status: text('status').notNull().default('logged')`, no `DiveStatus` type), `src/db/dives.ts` (insert writes `'logged'`; every update sets `status: 'logged'`; the reader ignores the column; the reorder filter at `:495` goes — every live dive is orderable), `src/domain/diveFixture.ts`, `src/domain/dataExport.ts` (the `status` column stays, cell `'logged'`; docblock updated), `src/domain/import/suunto.ts`, `src/domain/trips.ts` (delete `splitPlanned`), `src/domain/diveNumber.ts` (`DiveOrdering` without `status`), every test fixture still naming `status`.
- Test: `src/db/dives.test.ts`, `src/db/useDives.test.ts`, `src/domain/dataExport.test.ts`, `src/domain/trips.test.ts`.

- [ ] **Step 1: Write the failing tests** — `a row stored as planned reads as an ordinary dive` (seed SQLite with `status = 'planned'`: `useDives` returns it, `assignDiveNumbers` numbers it, `groupIntoTrips` puts it in its trip, `missingBasicsById` tags it when it lacks a site); `an update writes logged` (edit that row → the column reads `'logged'`); `the export's status cell is logged`.
- [ ] **Step 2: Run** `npx jest src/db src/domain/dataExport src/domain/trips` — FAIL.
- [ ] **Step 3: Implement**; let `npm run typecheck` find every remaining reader and remove it.
- [ ] **Step 4: Run** `npm run typecheck && npm run lint && npm test -- --ci` — PASS; then `grep -rn "'planned'\|DiveStatus\|splitPlanned\|Up next" src` returns only the db test fixture that seeds a legacy row.
- [ ] **Step 5: Commit** — `git commit -am "Status leaves the domain: the column stays, always logged, read by nothing (#40)"`

### Task 8: DESIGN.md

**Files:**
- Modify: `DESIGN.md` — §2.4 rewritten as *Unfinished dives* (the two cases, the rule, the tag, the card, *Fill in*); §2.1 (carry-over source: newest dive dated today or earlier); §3 (Dives: no *Up next*; dive detail: the card, no *Complete dive*, no *Status* row; Settings' gear counts); §0.6 (the title line's "planned dives are excluded", the *Up next* header paragraph, the ⋯ sheet's *Planned dive*, the chip sentence at the end, the new tag and card with their styles); §6 (`status` kept, always `logged`, read by nothing); §9 as fits; §10 — a new entry: why plans went (the owner's two cases), what it supersedes (issue #40's first proposal; M1d's "a dive's status changes in exactly one place: the form's own Logged/Planned control"; the *Up next* decisions), site and max depth always asked and why (the builder check's seven-dive hole), the 30-day window and why (an imported dive-computer history), and the A2 pick with what was rejected.
- Test: `npm test -- --ci` (the doc-driven sweeps, if any, stay green).

- [ ] **Step 1:** `grep -n -i "planned\|up next\|complete dive\|Logged/Planned" DESIGN.md` and edit each hit per the list above.
- [ ] **Step 2: Run** `npm run typecheck && npm run lint && npm test -- --ci` — PASS.
- [ ] **Step 3: Commit** — `git commit -am "DESIGN.md: unfinished dives replace planned dives (#40)"`

## After the tasks

A whole-branch review, then a simulator pass on an iPhone in dark and light, English and Czech, with invented dives covering both cases (a site-less dive from a rented computer, a dive written before diving), screenshots on the `pr-screenshots` branch under `issue-40/`, rebase on `main`, and a PR whose body says `Closes #40` and ends with *Needs your call* if anything is left open. After merge, the board moves from *Work in progress* to page A.

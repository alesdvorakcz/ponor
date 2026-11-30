# On this dive — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Issue #63. A dive records what it included — the site's types it actually met, Night, Training with its
course and instructor — the form offers that set from the picked site and presets Night from sunset at the site,
*Water & entry* folds to one line when the site supplies it, and the detail shows the set as its own cluster plus the
site's altitude from 300 m.

**Architecture:** Two new `dives` columns (`features` token set like `equipment`, `course` text) go through the
device schema, a Drizzle migration, sync, both exports and the server files 2 and 4 in place. Pure domain modules
decide the offered set, the fold, the site's ways in and the Night rule (`sun.ts`, with a bundled coordinates →
time-zone table). The form gains a section file of its own (`DiveFormOnThisDive.tsx`), and the detail a cluster and
an altitude row.

**Tech Stack:** Expo SDK 58, React Native 0.88 (Hermes), TypeScript, expo-router, react-hook-form 7 + zod 4,
Drizzle (expo-sqlite), Supabase Postgres, i18next, Jest + @testing-library/react-native,
`@photostructure/tz-lookup` 11.8.0 (new).

**Spec:** `docs/superpowers/specs/2026-11-30-on-this-dive-design.md`, and issue #63's body. The board *On this dive*
on the design canvas (strips 1–5) is the visual target: 1 the whole form at a site, 2 Night and Training,
3 other features and no site, 4 several ways in, 5 the detail and the altitude row.

## Global Constraints

- Before every commit that ends a task, run CI's exact checks:
  `npx expo customize tsconfig.json && npm run typecheck && npm run lint && npm test -- --ci`.
- Tokens only (`theme.*`), never colour literals; new styles go in `src/theme/styles.ts`.
- Every string in both `src/i18n/en.ts` and `src/i18n/cs.ts` (parity test `src/i18n/index.test.ts`).
- §10 store-and-flag: a `features` token this build doesn't know is kept through read, edit and save, and never drawn.
- No colour for a height: the altitude row is plain ink (§0.1).
- Don't add an export to `src/domain/derived.ts` (the detail's mark-count test counts them); no new row carries `=`.
- Public repo: no artifact links, no real dive times or places in fixtures, commits or the PR.
- Commit at the end of each task with a plain subject line; no attribution lines.
- Feature tokens, in this order (the tile order): `wreck reef wall pinnacle canyon swim_through muck drift blue_water
  night training`. Altitude diving starts at **300 m** (`>=`).

## Review Focus

1. **A dive logged days later on a phone in another time zone** must preset Night from the *site's* zone, never the
   device's. Pinned in Task 2 by a second test file run under `TZ=Pacific/Kiritimati` (the repo's
   `*.utc-plus-14.test.ts` pattern).
2. **The site row arrives after the time in, or the site changes to one without a position,** while the rule still
   owns Night: Night follows the latest answer, and is taken back off when the answer becomes "no preset". Pinned in
   Task 5.
3. **Opening a pre-#63 dive and saving it untouched** writes no `features` and no `course` key. Pinned in Task 4.
4. **A newer build's token** (`cavern`) survives an edit save and never draws a tile, on the form or the detail.
   Pinned in Tasks 4, 5 and 7.
5. **Training turned off after typing a course**: the course is not stored on a new dive, and an edited dive that
   had one gets `course: null` in its patch. Pinned in Task 4.

---

### Task 1: The two columns, end to end (device, sync, server, exports)

**Files:**
- Modify: `src/domain/types.ts` (vocabularies near `EQUIPMENT_VALUES` L60/L159; `Dive` L281-384), `src/domain/types.test.ts` (L116-118 style, L159 count 17 → 18)
- Modify: `src/db/schema.ts` (decoders L72-80, dives L210 and L213-214), `src/db/dives.ts` (`toDive` L119), `src/db/dives.test.ts`
- Create: `src/db/migrations/0011_dive_features_course.sql` + `meta/0011_snapshot.json`, `meta/_journal.json`, `migrations.js` — **generated** by `npm run db:generate -- --name dive_features_course`, never hand-written
- Modify: `src/db/migrationUpgrade.test.ts`, `src/db/schemaParity.test.ts` (`SETS` L522-531), `src/cloud/sync.test.ts` (`NOT_NULL_DEFAULTS` L122)
- Modify: `src/format/units.ts` (`DIVE_FIELD_QUANTITY` L476-528), `src/domain/diveFixture.ts` (L36-37)
- Modify: `supabase/migrations/20260902090100_schema.sql` (dives L90-132, header comment L33-40), `supabase/migrations/20260902090300_sync_rpcs.sql` (`push_changes` dives L330-368), `supabase/README.md` (intro L1-14, new *Applying #63* section after *Applying #44*, parity list L491, *Applied*)
- Modify: `src/domain/dataExport.ts` (CSV `diveColumns` after `equipment` L345 and after `guide` L349), `src/domain/dataExport.test.ts`

**Interfaces:**
- Produces, in `types.ts`:
  - `DIVE_FEATURE_VALUES = [...SITE_TYPE_VALUES, 'night', 'training'] as const` and `type DiveFeature`
  - `Dive.features: DiveFeature[]` (never null, `[]` when unrecorded) and `Dive.course: string | null`
- Produces column names `features` / `course` on device and server.

- [ ] **Step 1: Write the failing tests**
  - `types.test.ts`: `DIVE_FEATURE_VALUES` equals the eleven tokens in the order above; the `*_VALUES` count is 18.
  - `dives.test.ts`: a new dive reads `features: []` and `course: null`; `['wreck','night']` round-trips; the existing
    corruption cases (`it.each(corruptions)`, L180-194) repeated for `features` read `[]`.
  - `migrationUpgrade.test.ts`: find the migration containing `` `features` ``, insert a dive before it, apply it,
    expect `features: '[]'`, `course: null`, other columns unchanged (copy the altitude case, L134-155).
  - `dataExport.test.ts`: the CSV header gains `features` after `equipment` and `course` after `guide`; a dive with
    `features: ['wreck','night']`, `course: 'AOW · Deep'` writes `wreck night` and `AOW · Deep`.
- [ ] **Step 2:** Run `npm test -- src/domain/types.test.ts src/db src/domain/dataExport.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Types and fixture first (`features: []`, `course: null`); `featuresJson =
  jsonArray<DiveFeature>()`; `features ... .notNull().default(sql\`'[]'\`)`, `course: text('course')`; then
  `npm run db:generate -- --name dive_features_course` and check the SQL is exactly two `ALTER TABLE \`dives\` ADD`
  lines (`features` text default '[]' not null, `course` text). `toDive`: `features: Array.isArray(row.features) ?
  row.features : []`. `DIVE_FIELD_QUANTITY`: `features: null`, `course: null`. `SETS` gains `'dives.features'` (sorted
  position). `NOT_NULL_DEFAULTS.dives` gains `features: []`. CSV: `wordsOf(dive.features).join(' ')`,
  `textCell(dive.course)`. `EXPORT_VERSION` stays 2 (additive keys never bumped it).
- [ ] **Step 4: Server files in place.** File 2: `features jsonb not null default '[]'::jsonb,` beside `equipment`,
  `course text,` beside `guide`; name `features` in the header comment's `'[]'` list. File 4 `push_changes` dives:
  insert list, `coalesce(incoming.features, '[]'::jsonb)` and `incoming.course` in the select, `features =
  excluded.features, course = excluded.course` in the update. README *Applying #63 to a project that already has files
  1–7*: one paste —
  ```sql
  begin;
  alter table public.dives
    add column if not exists features jsonb not null default '[]'::jsonb,
    add column if not exists course text;
  -- the whole of migrations/20260902090300_sync_rpcs.sql (file 4), pasted here
  commit;
  ```
  — **before** installing the build (`sync_reject_unknown_keys` refuses the new keys, and a new build's pull throws on
  the missing columns). Say that a pre-#63 build keeps syncing but a dive it saves resets both columns. Add `features`
  to the parity section's JSON-array list (L491); update the intro.
- [ ] **Step 5:** Run the CI checks. Expected: PASS (`schemaParity` and `syncRpcParity` included).
- [ ] **Step 6:** Commit `Dives gain features and course, on the phone and the server (#63)`.

### Task 2: Sunrise, sunset and the site's time zone

**Files:**
- Modify: `package.json`, `package-lock.json` — `npm install --save-exact @photostructure/tz-lookup@11.8.0`
- Create: `src/domain/sun.ts`, `src/domain/sun.test.ts`, `src/domain/sun.utc-plus-14.test.ts` (copy the header of `src/domain/datetime.utc-plus-14.test.ts` that sets the zone)

**Interfaces:**
- Produces, in `sun.ts`:
  - `zoneAt(latitude: number, longitude: number): string | null` — IANA zone from `tz-lookup`; `null` on throw or non-finite input
  - `sunTimes(latitude: number, longitude: number, date: string): { sunrise: string; sunset: string } | null` — local `HH:MM` at the site on calendar date `YYYY-MM-DD`; `null` for polar day/night, unknown zone, or `Intl` refusing the zone
  - `nightAt(input: { latitude: number | null; longitude: number | null; date: string; timeIn: string | null }): { night: boolean; because: 'after_sunset' | 'before_sunrise' | null; at: string | null } | null` — `night` when `timeIn >= sunset` or `timeIn < sunrise`; `because`/`at` name the edge that made it night (`null`s when not night); `null` whenever there is no answer

- [ ] **Step 1: Write the failing tests** (`sun.test.ts`; times within ±1 minute of these, computed from NOAA's formulas):
  - Vis 43.0353, 16.1608, `2026-05-18` (CEST): sunrise `05:29`, sunset `20:15`; `nightAt` at `20:40` → `{ night: true, because: 'after_sunset', at: '20:15' }`; at `09:42` → `{ night: false, because: null, at: null }`; at `05:00` → `{ night: true, because: 'before_sunrise', at: '05:29' }`
  - Vis `2026-12-21` (CET): sunset `16:23`
  - Cozumel 20.42, -86.92, `2026-03-03` (UTC-5): sunset `18:53`
  - Sydney -33.86, 151.21, `2026-06-21` (UTC+10): sunrise `07:00`, sunset `16:54`
  - Tromsø 69.65, 18.96: `2026-06-21` → `null`; `2026-12-21` → `null`
  - `nightAt` → `null` for a null latitude, a null `timeIn`, a malformed date, and when `zoneAt` returns null
  - `sun.utc-plus-14.test.ts`: the Vis `20:40` and `09:42` cases give the same answers with the process in UTC+14
- [ ] **Step 2:** Run `npm test -- src/domain/sun`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement.** NOAA general solar position (zenith 90.833°) for the calendar date at the site's
  longitude, giving sunrise/sunset in UTC minutes from that date's UTC midnight (may fall outside 0–1440); convert to
  the site's local wall clock with the zone's offset at that instant, read from `new Intl.DateTimeFormat('en-US', {
  timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
  }).formatToParts(...)`. Compare `HH:MM` strings through `domain/datetime.ts` helpers (never `new Date('YYYY-MM-DD')`).
  Wrap every `Intl` use in try/catch → `null`.
- [ ] **Step 4:** Run `npm test -- src/domain/sun`. Expected: PASS.
- [ ] **Step 5:** CI checks; commit `Work out sunrise and sunset at a site, in its own time zone (#63)`.

### Task 3: Icons, words and the feature vocabulary

**Files:**
- Modify: `src/components/icons/conditionIconData.ts` — add names `'night'`, `'training'`, `'figure.altitude'`; their element lists are in `.superpowers/kept/issue-63/canvas/cat8_extra.json` (keys `night.moon`, `training.card`, `figure.altitude`), copied verbatim as data
- Modify: `src/components/ConditionIcon.tsx` (`IconField` L115, `conditionIconFor` L139-164, `DepthGlyph` L103-113), `src/components/ConditionIcon.test.tsx` (L27-45, L49-74, L112-128)
- Modify: `src/format/display.ts` (beside `formatEquipmentToken` L2060), `src/format/display.test.ts`
- Modify: `src/i18n/en.ts`, `src/i18n/cs.ts`

**Interfaces:**
- Produces:
  - `IconField` gains `'feature'`; `conditionIconFor('feature', token)` → `siteType.<token>` for site types, `'night'`, `'training'`, else `null`
  - `FigureGlyph({ figure: 'maxDepth' | 'avgDepth' | 'altitude', scheme })`; `DepthGlyph` becomes a wrapper over it (callers unchanged)
  - `formatFeature(token: string): string | null` — site types through `formatPlaceToken('siteTypes', …)`, `night`/`training` through `vocabulary.diveFeatures.*`, unknown → `null`
  - i18n: `vocabulary.diveFeatures { night: 'Night' / 'Noc', training: 'Training' / 'Výcvik' }`; `field.onThisDive` 'On this dive' / 'Na tomto ponoru'; `field.anyThatApply` 'any that apply' / 'vše, co platí'; `field.otherFeatures` '+ Other features' / '+ Další typy'; `field.features` '+ Features' / '+ Typy lokalit'; `field.notListedHere` 'Not listed for this site' / 'Lokalita je neuvádí'; `field.course` 'Course' / 'Kurz'; `field.instructor` 'Instructor' / 'Instruktor'; `field.nightAfterSunset` 'Night: after sunset, {{time}}' / 'Noc: po západu slunce, {{time}}'; `field.nightBeforeSunrise` 'Night: before sunrise, {{time}}' / 'Noc: před východem slunce, {{time}}'; `field.fromTheSite` 'from the site' / 'z lokality'; `field.siteWaysIn` 'the site’s ways in' / 'vstupy lokality'; `group.onThisDive` 'On this dive' / 'Na tomto ponoru'

- [ ] **Step 1: Failing tests:** `conditionIconFor('feature', …)` for `wreck`, `swim_through`, `night`, `training`, `cavern` (→ null); the "drawing for every value" sweep covers every `DIVE_FEATURE_VALUES` member; `FigureGlyph figure="altitude"` is 24 wide in label ink on the screen ground (extend the `DepthGlyph` `it.each`); `formatFeature` en and cs for `blue_water`, `night`, `training`, and `null` for `cavern`.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement as the Interfaces say.
- [ ] **Step 4:** CI checks; commit `Night, Training and the altitude glyph join the drawn icons (#63)`.

### Task 4: Form data rules — schema, carry-over, the offered set, the fold, the ways in

**Files:**
- Modify: `src/domain/diveFormSchema.ts` (`optionalTokenSet` L333-336, schema L494-553, `sameEquipment` L994-1002, `toDivePatch` L1039-1077), `src/domain/diveFormSchema.test.ts`
- Modify: `src/domain/carryOver.ts` (`CARRIED_FIELDS` L38-45, `carriedValue` L197-202, docblock), `src/domain/carryOver.test.ts` (fixture L13-26, sweep L216-224)
- Create: `src/domain/onThisDive.ts`, `src/domain/onThisDive.test.ts`
- Modify: `src/screens/DiveFormScreen.tsx` only where the typechecker demands it: `blankFormValues` (`features: []`, `course: null`) and the layout lists (`features`, `course` go in a new `ON_THIS_DIVE_FIELDS = ['features', 'course']` that `FORM_FIELD_ORDER` reads right after `CORE_STRIP_FIELDS`); `src/screens/DiveFormScreen.test.tsx` placement tables (`places every field…` L790-805, `FIELD_LABELS` L843-874 with `features` → 'On this dive', `course` → 'Course')

**Interfaces:**
- Consumes: `DiveFeature`, `DIVE_FEATURE_VALUES` (Task 1).
- Produces:
  - `tokenSet<T extends string>()` replacing `optionalTokenSet` (non-array → `[]`, copies, keeps unknown members); `sameTokenSet(a, b): boolean` replacing `sameEquipment`
  - `diveFormSchema` gains `features: tokenSet<DiveFeature>()` and `course: optionalText`
  - `withCourseOnlyForTraining<T extends { features: readonly string[]; course: string | null }>(values: T): T` in `diveFormSchema.ts` — `course: null` unless `features` holds `training`; this task applies it in `DiveFormScreen`'s `onValid` on both paths, beside `oceanIsSalt`
  - `CARRIED_FIELDS` gains `'features'`, `'course'`; `carriedValue('features')` → `previous.features.filter((t) => t === 'training')`
  - in `onThisDive.ts`:
    - `offeredFeatures(siteTypes: readonly string[] | null, held: readonly string[]): { offered: DiveFeature[]; others: DiveFeature[] }` — `offered` = the site's known types ∪ held known site types, in vocabulary order, then `night`, `training`; `others` = the remaining site types in vocabulary order
    - `siteWaysIn(site: Pick<DiveSite, 'entry'> | null): Entry[] | null` — the site's known ways in, in `ENTRY_VALUES` order, when there are two or more; else `null`
    - `waterFold(site: Pick<DiveSite, 'waterBody' | 'salinity' | 'entry'> | null, values: { waterBody: string | null; salinity: string | null; entry: string | null }): { waterBody: WaterBody; entry: Entry | null } | null` — non-null exactly when the site has a water body, the dive's water body equals it, the dive's salinity equals what `salinityFor` gives that water body or the site's own salinity, and the entry is: the site's single way in (one way), any of the site's ways or null (several), null (none). `entry` in the result is set only for a one-way site (several-way sites show their own row)

- [ ] **Step 1: Failing tests**
  - `diveFormSchema.test.ts`: `features` parse keeps `cavern`; `toDivePatch` of an untouched pre-#63 dive (`features: []`, `course: null`) is `{}`; reordering `['night','wreck']` ↔ `['wreck','night']` writes no patch; a changed set patches `features`; `withCourseOnlyForTraining` nulls `course` without `training` and keeps it with; an edit that turns Training off patches `course: null`.
  - `carryOver.test.ts`: from a previous dive with `features: ['wreck','night','training','cavern']`, `course: 'AOW · Deep'`, `guide: 'Jana K.'` the next dive gets `features: ['training']`, the course and the guide; skip `features` in the generic sweep.
  - `onThisDive.test.ts`: `offeredFeatures(['wall','wreck','cavern'], [])` → offered `wreck wall night training`, others the other seven; `offeredFeatures(null, ['reef','cavern'])` → offered `reef night training`; `siteWaysIn({ entry: ['boat','shore'] })` → `['shore','boat']`, one way → `null`, `[]` → `null`; `waterFold` true for ocean + salt + the single way, ocean + salt + null entry on a two-way site, false after the water body changed, false for a site with no water body, false for null site.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement. `features` belongs to no `FORM_GROUPS` entry; `course` neither (both in `ON_THIS_DIVE_FIELDS`), and `guide` stays in `people` as its home.
- [ ] **Step 4:** CI checks; commit `Form rules for what one dive included, the fold and the site's ways in (#63)`.

### Task 5: The form's *On this dive* section, Night preset and Training

**Files:**
- Create: `src/screens/DiveFormOnThisDive.tsx` (the way `DiveFormGas.tsx` is split out)
- Modify: `src/components/TokenChips.tsx` (+ test) — optional `marked?: ReadonlySet<T>` drawing `CarriedMark` (size 12) in a selected tile's top-right corner, announced by the existing carried wording
- Modify: `src/screens/DiveFormScreen.tsx` (render after the core strip `</View>` L3237, before `times` L3243; People group L3535-3562; `hasVisibleCarryOver`/`CARRIED_WITHOUT_A_MARK` L2063-2071; Night rule state beside `fromWaterBody`), `src/theme/styles.ts`
- Modify: `src/screens/DiveFormScreen.test.tsx` (new `describe('On this dive')`; a `pressFeature(t, word)` helper finding role `checkbox`)

**Interfaces:**
- Consumes: `offeredFeatures`, `withCourseOnlyForTraining` (Task 4), `nightAt` (Task 2), `conditionIconFor('feature')`, `formatFeature`, i18n keys (Task 3).
- Produces: `OnThisDiveSection` props `{ control; scheme; siteTypes: readonly string[] | null; hasSite: boolean; nightCaption: string | null; carriedTraining: boolean; onFeaturesTouched(previous: readonly string[], next: readonly string[]): void; carryOver: CarryOverControls; history }` — renders the set (`TokenChips`, `layout="tiles"`, icon `drawnIcon('feature')`), the `+ Other features` / `+ Features` pill, the *Not listed for this site* line with the others, and, with `training` held, the Course row and the `guide` row labelled *Instructor* (`ControlledTextField`, carried mark and × as today).

- [ ] **Step 1: Failing tests** (site given through `mockUseDiveSites` with `siteTypes: ['wreck','wall','swim_through']`, `latitude: 43.0353`, `longitude: 16.1608`):
  - the set offers Wreck, Wall, Swim-through, Night, Training, none checked; `+ Other features` adds the six others under *Not listed for this site*; with no site: Night, Training and `+ Features`
  - pressing Wreck and Night saves `features: ['wreck','night']`
  - create mode, date `2026-05-18`: picking time in `20:40` checks Night and shows `Night: after sunset, 20:15`; changing it to `09:42` unchecks Night and drops the caption; pressing Night first, then picking `20:40`, leaves Night as pressed with no caption
  - (Review Focus 2) the site row answering only after `20:40` was picked still checks Night; switching to a site with null position unchecks it
  - edit mode: a stored dive at `20:40` with `features: []` is never flipped
  - Training: pressing it shows Course and *Instructor* (the guide's value) under the set and removes *Guide* from People; carried from `features: ['training']`, `course`, `guide` it shows the tile's mark and both rows' marks and ×; the carried caption shows when only `training` carried
  - (Review Focus 4) edit a dive holding `['reef','cavern']` at a site listing `wall`: Reef shows checked, no tile for `cavern`, save untouched → no patch; press Wall → patch `features` contains `cavern`
- [ ] **Step 2:** Run `npm test -- src/screens/DiveFormScreen.test.tsx -t "On this dive"`. Expected: FAIL.
- [ ] **Step 3: Implement.** The Night rule: state `nightRule: 'auto' | 'decided'` (create mode starts `auto`, edit `decided`); while `auto`, an effect on `[timeIn, date, heldSite?.latitude, heldSite?.longitude]` (stale-guarded like `country` at L2452) sets `night` in or out of `features` with `setValue(..., { shouldDirty: true })` from `nightAt(...)?.night ?? false`; the caption is `t(because === 'after_sunset' ? 'field.nightAfterSunset' : 'field.nightBeforeSunrise', { time: at })` while `auto` and night. `onFeaturesTouched(previous, next)`: a press that changes `night`'s membership sets `decided` (other tiles leave the rule alone); a press that changes `training`'s membership calls `noteTouched('features')`, which drops the tile's mark (other tiles leave the carried training marked). The training mark: `carried.paths.has('features')` and `training` held; `hasVisibleCarryOver(paths, values)` counts `features` only when it holds `training` (keep `features` out of the plain-path count). Tests add: pressing Wreck after a `20:40` preset keeps the rule live; pressing Wreck keeps a carried Training's mark. The People group renders `guide` only without `training`.
- [ ] **Step 4:** Run the file. Expected: PASS. Then the CI checks; fix the placement/order tables the new section touches (`renders exactly the fields…`, `SECTION_ORDER`, `CARRIED_ROWS`/`CARRIED_WITHOUT_A_ROW`, `FULLY_CARRIED` with a `course`).
- [ ] **Step 5:** Commit `Dive form: what this dive included, Night from sunset, training carried (#63)`.

### Task 6: *Water & entry* folds, and a several-way site asks its entry

**Files:**
- Modify: `src/components/FormGroup.tsx` (+ test) — optional `hintCaption?: string`, drawn under `hint` (mono 11, muted, right-aligned), only while closed
- Modify: `src/screens/DiveFormScreen.tsx` (`groupProps` L2555-2560, water group L3430-3476), `src/theme/styles.ts` (`formGroupHintCaption`)
- Modify: `src/screens/DiveFormScreen.test.tsx`

**Interfaces:**
- Consumes: `waterFold`, `siteWaysIn` (Task 4), `formatWaterBody`, `formatEntry`.
- Produces: `groupProps('water')` → `expanded: toggled.get('water') ?? (fold ? false : openByRule.has('water'))`, `hint: fold ? [formatWaterBody(fold.waterBody), fold.entry && formatEntry(fold.entry)].filter(Boolean).join(' · ') : undefined`, `hintCaption: fold ? t('field.fromTheSite') : undefined`, where `fold = waterFold(heldSite, liveValues)`; a several-way row: `ControlledOptionField name="entry"` with `options={siteWaysIn(heldSite)}`, tiles, `caption={t('field.siteWaysIn')}`, rendered under the closed water group and only while it is closed.

- [ ] **Step 1: Failing tests:**
  - at a boat-only ocean site, a new dive shows *Water & entry* closed with `Ocean · Boat` and `from the site`, also with `stubOpenGroups({ water: true })`; opening it shows today's rows; changing the water body there leaves it open
  - no site: today's group, no hint
  - shore + boat site: closed group with `Ocean`, an Entry row offering Shore and Boat only, captioned *the site’s ways in*; pressing Boat saves `entry: 'boat'` and the row stays; opening the group shows the full Entry row once (never two)
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement as the Interfaces say.
- [ ] **Step 4:** CI checks; commit `Water & entry folds to one line when the site supplies it (#63)`.

### Task 7: The dive detail — *On this dive* cluster and the altitude row

**Files:**
- Modify: `src/components/ConditionTiles.tsx` (+ test) — `label` optional; without it no caption is drawn and the announcement is the value alone
- Modify: `src/screens/DiveDetailScreen.tsx` (before Conditions L1214; `first=` logic L1214/L1228; `equipmentFields` L746-747; Site & centre L1240-1246), `src/screens/DiveDetailScreen.test.tsx`
- Modify: `src/domain/onThisDive.ts` (+ test) — the 300 m constant

**Interfaces:**
- Consumes: `conditionIconFor('feature')`, `formatFeature`, `FigureGlyph` (Task 3), `formatAltitude` (`format/display.ts` L203), `useDiveSite` (already read at L996).
- Produces: `featureTiles(dive: Dive): ConditionTile[]` (known tokens only, vocabulary order, no label); `ALTITUDE_DIVING_FROM_M = 300` in `src/domain/onThisDive.ts`.

- [ ] **Step 1: Failing tests:**
  - a dive with `features: ['night','wreck','training','cavern']`, `course`, `guide` shows *On this dive* before *Conditions* with tiles Wreck, Night, Training (no captions, no `cavern`), then Course and Instructor; *Equipment & people* holds Buddy but no Guide; without `training` the guide stays in *Equipment & people* and there is no Course row
  - a bare dive shows no *On this dive* heading; the first cluster is still flush (`starts the first cluster flush…` L2460 still holds, and a features-only dive puts the flush on *On this dive*)
  - a site with `altitudeM: 525` puts *Altitude* `525 m` after *Site*, led by one glyph, in `detailValue` ink (not a band colour); `299` and `undefined` show no row; imperial shows `1722 ft`
  - Czech: `Na tomto ponoru`, `Kurz`, `Instruktor`, `Nadmořská výška`
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement; update the counts the explorer-listed tests pin only where a fixture now has features.
- [ ] **Step 4:** CI checks; commit `Dive detail: what this dive included, and the site's altitude from 300 m (#63)`.

### Task 8: DESIGN.md, the simulator, the PR

**Files:**
- Modify: `DESIGN.md` — §0.6 (the tile's carried mark, the group's summary + caption), §2.1 (training and course carry; Night preset), §2.2 (the fold bends "data carried → open" for *Water & entry*; Entry under the fold), §6 (`features`, `course`), §9 (#63 built; the shelf line at L800 updated), §10 (detail A, entry A, the zone table over longitude or device zone, course stored only with training, Night never flipped on edit)
- Modify: `supabase/README.md` *Applied* only after the owner pastes (not in this PR)

- [ ] **Step 1:** Write the DESIGN.md entries.
- [ ] **Step 2:** On the iOS simulator (dev client, Metro on the main checkout's 8081): a new dive at an invented site near Vis with time in `20:40` checks Night with its caption — this is the check that Hermes honours `Intl` time zones; screenshot the form (set, fold, several-way Entry) and the detail, dark English and light Czech, invented data only; push them to the `pr-screenshots` branch under `issue-63/`.
- [ ] **Step 3:** CI checks; commit `DESIGN.md: what one dive included (#63)`; rebase on `origin/main`; push `issue-63-on-this-dive`; open the PR with `Closes #63`, the *Applying #63* paste called out for the owner, screenshots, and *Needs your call*.

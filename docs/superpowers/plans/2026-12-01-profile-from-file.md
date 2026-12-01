# A computer's profile for a dive logged by hand — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On a dive with no profile, ⋯ › *Add profile from a file* reads one dive-computer export, shows on an *Add profile* page what it would change, and writes the profile and the file's facts onto that same dive (issue #25).

**Architecture:** A pure merge in `domain/import/profileMerge.ts` (what the file changes, the gas pairing, the offers, the resulting patch); a writer in `db/attachProfile.ts` (identity check, `updateDive` then `putDiveSamples`); the detail's record sheet starts the flow and hands the parsed file to a new pushed page through a token registry like `navigation/placePick.ts`.

**Tech Stack:** Expo + TypeScript, expo-router, expo-sqlite + Drizzle, i18next (en + cs), Jest + @testing-library/react-native.

**Spec:** `docs/superpowers/specs/2026-12-01-profile-from-file-design.md` (read it first; § numbers below are the spec's). The approved board is on the design canvas, page *Work in progress*, board *A computer's profile for a dive logged by hand*; generator copy in the main checkout's `.superpowers/kept/issue-25/canvas/gen25.py` holds the exact en/cs wording.

## Global Constraints

- Colour is depth and nothing else (DESIGN.md §0.1): controls monochrome, the primary button inverted ink, no colour literals — styles come from §0.2's tokens via `src/theme/styles.ts`.
- SI stored, converted at display through `src/format/display.ts` / `src/format/units.ts`.
- Every string in `src/i18n/en.ts` and `src/i18n/cs.ts`; Czech app copy is formal (*vy*), the app's word is *láhev*.
- Dark and light both.
- No change to the server, the sync protocol, or the stored shape of a dive (`import_source`, `import_id`, `import_device`, `tanks` and `dive_samples` already exist).
- §0.4: a profile is drawn only from a real series; no placeholder.
- The repo is public: no personal data (real dive times/places) in code, tests, commits or the PR. The Suunto fixtures in `src/domain/import/__fixtures__/` are already public.
- CI's exact checks, run before each commit that touches code: `npm run typecheck`, `npm run lint`, `npm test -- --ci`, `node --test 'scripts/osm/*.test.mjs'`.

## Review Focus

1. **Imperial units** — a value equal at display precision in feet / °F / psi is not listed (§3), and every listed value reads in the diver's units. Test in Task 7.
2. **A second press on *Add profile*** while the first write runs writes once. Test in Task 7.
3. **The dive deleted while the page is open** (another device's delete pulled, or deleted here) — nothing is written, the diver is told, the page closes. Tests in Tasks 4 and 7.
4. **Sidemount with two transmitters** — a Suunto file sets two gases of the same mix; gas 2 pairs with `right`, not *Don't use*. *(A refinement of spec §4's later-gas rule: the unpaired partner of a paired sidemount side is matched first. Record it in DESIGN.md §10.)* Test in Task 1.
5. **A JS reload under the page** (an unknown token) closes it without writing. Tests in Tasks 5 and 7.

---

### Task 1: The merge — what the file measured, and which gas is which cylinder

**Files:**
- Create: `src/domain/import/profileMerge.ts`
- Test: `src/domain/import/profileMerge.test.ts`

**Interfaces:**
- Consumes: `Dive`, `Tank` (`src/domain/types.ts`); `ImportedDive` (`src/domain/import/types.ts`); `isBackGas`, `normalizeTanks` (`src/domain/cylinders.ts`).
- Produces:
  - `MEASURED_FIELDS = ['date', 'timeIn', 'maxDepthM', 'durationMin', 'avgDepthM', 'waterTempC'] as const` (the board's row order), `type MeasuredField`
  - `interface MeasuredChange { field: MeasuredField; kind: 'change' | 'fill'; yours: string | number | null; computer: string | number }`
  - `measuredChanges(dive: Dive, file: ImportedDive['dive']): MeasuredChange[]` — one entry per field the file carries (non-null) whose value is not strictly equal to the dive's, in `MEASURED_FIELDS` order (date first); `kind: 'fill'` when the dive's is null. Display-precision equality is the screen's job (Task 7).
  - `type Pairing = { kind: 'cylinder'; index: number } | { kind: 'add' } | { kind: 'skip' }`
  - `proposePairing(tanks: readonly Tank[], gases: readonly Tank[]): Pairing[]` — `tanks` already normalised; `gases` is `ImportedDive['dive'].tanks`; one `Pairing` per gas.
  - `movePairing(pairing: readonly Pairing[], gas: number, to: Pairing): Pairing[]`

- [ ] **Step 1: Write the failing tests** — build dives with `dive()` from `src/domain/diveFixture.ts` and gases as importer tanks (`role: 'back' | 'deco'`, `sizeBasis: null`). Cases and assertions:
  - `measuredChanges`: dive `{ timeIn: '10:30', maxDepthM: 25, durationMin: 40, avgDepthM: null, waterTempC: null }` vs file `{ timeIn: '10:32', maxDepthM: 24.3, durationMin: 41, avgDepthM: 14.2, waterTempC: 18 }` → fields `['timeIn','maxDepthM','durationMin','avgDepthM','waterTempC']` in that order (MEASURED_FIELDS order), kinds `change, change, change, fill, fill`, `yours` of the first `'10:30'`.
  - a different date comes first with `kind: 'change'`; a field the file leaves null is never listed; an equal value is not listed.
  - `proposePairing`: back gas 12 l air + deco 7 l EAN50, gases `[air, EAN50, EAN80]` → `[{cylinder,0},{cylinder,1},{skip}]`.
  - sidemount `[left air, right air]`, one gas → `[{cylinder,0}]`; two air gases → `[{cylinder,0},{cylinder,1}]` (Review Focus 4).
  - `tanks: []`, gases `[air, EAN50]` → `[{add},{skip}]`; only a deco cylinder, gases `[air]` → `[{add}]`.
  - same O₂ but different He is not a match; a cylinder is paired at most once (two EAN50 gases, one EAN50 deco → second is `skip`).
  - `movePairing([{cylinder,0},{cylinder,1},{skip}], 2, {cylinder,1})` → `[{cylinder,0},{skip},{cylinder,1}]`.

- [ ] **Step 2: Run** `npx jest src/domain/import/profileMerge.test.ts` — expect FAIL (module not found).

- [ ] **Step 3: Implement** `profileMerge.ts`. Pairing rule (spec §4 + Review Focus 4): gas 0 → the first index with `isBackGas`, else `add`. Each later gas, in order → the first unpaired cylinder that is (a) the `right` partner of a paired `left` (or vice versa) with the same mix, else (b) a `stage`/`deco`/`bailout` cylinder with the same mix; else `skip`. Same mix = same `o2Pct` and same `hePct ?? 0`, both O₂ non-null.

- [ ] **Step 4: Run** the test — expect PASS.

- [ ] **Step 5: Commit** `git add src/domain/import/profileMerge.ts src/domain/import/profileMerge.test.ts && git commit -m "Profile merge: what a file measured, and which gas is which cylinder (#25)"`

---

### Task 2: The merge — what is offered, and the patch it all becomes

**Files:**
- Modify: `src/domain/import/profileMerge.ts`
- Test: `src/domain/import/profileMerge.test.ts`

**Interfaces:**
- Consumes: Task 1's types; `DivePatch` (`src/db/dives.ts`).
- Produces:
  - `type SettingField = 'size' | 'workingBar' | 'mix'`
  - `interface SettingOffer { gas: number; field: SettingField; yours: 'value' | 'assumed' | 'empty' }`
  - `settingOffers(tanks: readonly Tank[], gases: readonly Tank[], pairing: readonly Pairing[]): SettingOffer[]`
  - `offerKey(offer: Pick<SettingOffer, 'gas' | 'field'>): string` (`` `${gas}:${field}` ``)
  - `interface MergeChoices { pairing: Pairing[]; refused: ReadonlySet<string> }` — offer keys the diver set to *yours* / *Leave empty*; everything else takes the computer's (the one default, spec §3).
  - `mergedPatch(dive: Dive, imported: ImportedDive, source: string, choices: MergeChoices): DivePatch` — measured fields the file carries, `tanks` (always the full array), `importSource: source`, `importId: imported.importId`, `importDevice: imported.dive.importDevice ?? null`.

- [ ] **Step 1: Write the failing tests:**
  - `settingOffers` for a gas paired with a 15 l cylinder, gas 12 l / 200 bar / air, cylinder 15 l / no working pressure / air → `[{gas:0,field:'size',yours:'value'},{gas:0,field:'workingBar',yours:'empty'}]` (no mix offer: equal).
  - an assumed cylinder (`withAssumption(tank, 'Croatia')` or a literal AL80 with `sizeBasis:'assumed'`) → exactly one offer `{field:'size', yours:'assumed'}`, no `workingBar` offer.
  - a twinset (`configuration:'twinset'`) → no `size` / `workingBar` offers; a differing mix is still offered.
  - `sizeBasis:'not_specified'` → `size` offer with `yours:'empty'`.
  - an `add` pairing → offers for each setting the gas carries, all `yours:'empty'`; a `skip` → none; a file gas with no `sizeL` → no `size` offer.
  - `mergedPatch` with nothing refused: `maxDepthM 24.3`, `timeIn '10:32'`, back cylinder `sizeL 12`, `workingBar 200`, `startBar/endBar` from the gas, `sizeBasis null`, `importSource/importId/importDevice` set; `siteName`, `buddy`, `notes`, `gear` absent from the patch.
  - refused `'0:size'` keeps the cylinder's 15 l; refusing an assumed size keeps size, material, working pressure and `sizeBasis:'assumed'`; accepting it gives the file's size and working pressure, `material:null`, `sizeBasis:null`.
  - sidemount paired on `left`: accepted size and mix land on **both** sides, pressures only on `left`; `right` keeps its 200 → 80.
  - a gas with only `startBar` changes only `startBar`.
  - `add` for `tanks: []` appends `{ role:'back', sizeBasis:null, … }` carrying the gas's pressures; with `'0:size'` refused the new cylinder has `sizeL:null`; an `add` when a back gas exists gets `role:'deco'`; `skip` leaves `tanks` unchanged.

- [ ] **Step 2: Run** `npx jest src/domain/import/profileMerge.test.ts` — expect the new tests to FAIL.

- [ ] **Step 3: Implement** the three functions in `profileMerge.ts` (spec §3 table and §4 *What a pairing writes*). Sidemount partner = the other of `left`/`right`. Accepting a size on an assumed cylinder is `withoutAssumedSize` then the file's `sizeL` and `workingBar`.

- [ ] **Step 4: Run** the test — expect PASS.

- [ ] **Step 5: Commit** — `"Profile merge: offers for the computer's settings, and the patch (#25)"`

---

### Task 3: Reading one picked file

**Files:**
- Modify: `src/platform/pickImportFiles.ts`, `src/domain/import/registry.ts`
- Test: `src/platform/pickImportFiles.test.ts`, `src/domain/import/registry.test.ts`

**Interfaces:**
- Produces:
  - `pickImportFile(): Promise<ImportFile | 'cancelled' | 'unavailable'>` — `getDocumentAsync({ multiple: false, copyToCacheDirectory: true })`, no type filter; the same sentinels and reject rule as `pickImportFiles`.
  - `type ReadOne = { kind: 'read'; source: string; label: string; imported: ImportedDive } | { kind: 'unrecognised' } | { kind: 'unreadable' }`
  - `readImportFile(bytes: Uint8Array): ReadOne` in `registry.ts` — `unrecognised` when no importer claims it; `unreadable` when `parse` throws or yields ≠ 1 dive.

- [ ] **Step 1: Write the failing tests** — `pickImportFile` with the mocked `expo-document-picker` (as the existing tests mock it): one asset → its `{ name, bytes }`; `canceled` → `'cancelled'`; a throw → `'unavailable'`; asserts `multiple: false`. `readImportFile`: the `suunto-d5` fixture → `kind:'read'`, `source:'suunto-app-json'`, `imported.importId` equal to what `suuntoJsonImporter.parse` yields; plain `{}` JSON → `unrecognised`; a truncated Suunto file → `unreadable`; an importer stub yielding two dives → `unreadable`.
- [ ] **Step 2: Run** `npx jest src/platform/pickImportFiles.test.ts src/domain/import/registry.test.ts` — expect FAIL.
- [ ] **Step 3: Implement** both.
- [ ] **Step 4: Run** — expect PASS.
- [ ] **Step 5: Commit** — `"Read one picked dive-computer file (#25)"`

---

### Task 4: Writing it — the identity rule, dive then samples, and the import's live holder

**Files:**
- Create: `src/db/attachProfile.ts`
- Modify: `src/db/importDives.ts` (the `existing` lookup)
- Test: `src/db/attachProfile.test.ts`, `src/db/importDives.test.ts`

**Interfaces:**
- Consumes: `updateDive`, `getDive`, `DivePatch` (`src/db/dives.ts`); `putDiveSamples`, `getDiveSamples` (`src/db/diveSamples.ts`); `DiveSample` (`src/db/schema.ts`).
- Produces:
  - `type AttachRefusal = { kind: 'heldBy'; diveId: string } | { kind: 'otherFile' } | { kind: 'gone' }`
  - `type IdentityCheck = { ok: true; same: boolean } | { ok: false; refusal: AttachRefusal }`
  - `checkIdentity(db: Db, diveId: string, source: string, importId: string): Promise<IdentityCheck>` — `gone`: the dive is not live; `heldBy`: another **live** dive carries `(source, importId)`; `otherFile`: this dive carries a different non-null identity; `same: true`: this dive carries this identity.
  - `attachProfile(db: Db, diveId: string, input: { source: string; importId: string; patch: DivePatch | null; series: readonly DiveSample[] | null }): Promise<{ written: true } | { written: false; refusal: AttachRefusal }>` — re-runs `checkIdentity`; on `same` writes **samples only** (ignores `patch`); otherwise `updateDive(patch)` then `putDiveSamples` when `series` is non-null. A throw from either write propagates.

- [ ] **Step 1: Write the failing tests** (`createTestDb()` as `importDives.test.ts` does):
  - attaching writes the patch and the series; the dive keeps its id; `getDiveSamples` returns the series.
  - another live dive with the identity → `{ written:false, refusal:{ kind:'heldBy', diveId } }`, nothing written to either dive.
  - the only holder soft-deleted → written.
  - this dive already carries the identity → `same`: only samples written (a `patch` changing `maxDepthM` leaves it unchanged).
  - this dive carries another identity → `otherFile`; the dive soft-deleted → `gone` (Review Focus 3).
  - order: spy `putDiveSamples` to reject → the dive row already has the identity and no samples; then `importFiles` with the same file writes the profile onto **that** dive and creates none (the #9 completion).
  - `importDives.test.ts`: a soft-deleted dive and a live dive both hold one identity, the live one without a series → `importFiles` completes the live dive's profile (imported 1, no new dive); with the live one holding a series → `alreadyThere: 1`.
- [ ] **Step 2: Run** `npx jest src/db/attachProfile.test.ts src/db/importDives.test.ts` — expect FAIL.
- [ ] **Step 3: Implement** `attachProfile.ts`; in `importDives.ts` order the lookup live-first (`orderBy(sql\`${dives.deletedAt} is not null\`)`) and keep its docblock's reasoning, adding why (spec §7).
- [ ] **Step 4: Run** — expect PASS.
- [ ] **Step 5: Commit** — `"Attach a file's profile to a dive; the import prefers a live holder (#25)"`

---

### Task 5: Handing the file to the page

**Files:**
- Create: `src/navigation/profilePick.ts`
- Modify: `src/navigation/editDiveLink.ts`
- Test: `src/navigation/profilePick.test.ts`, `src/navigation/editDiveLink.test.ts`

**Interfaces:**
- Consumes: `ReadOne` (Task 3).
- Produces:
  - `addProfileHref(id: string, token: string): AddProfileHref` — `{ pathname: '/dive/[id]/profile', params: { id, token } }`, typed like `FillDiveHref`.
  - `interface PendingProfile { diveId: string; source: string; label: string; fileName: string; imported: ImportedDive; same: boolean }`
  - `openAddProfile(pending: PendingProfile): void` — registers under `newId()` and `router.push(addProfileHref(…))`.
  - `pendingProfile(token: string): PendingProfile | null`; `forgetProfile(token: string): void`.
- [ ] **Step 1: Write the failing tests** — open → push called with the href holding the token; `pendingProfile(token)` returns the entry; after `forgetProfile` it returns `null`; an unknown token returns `null` (Review Focus 5); `addProfileHref('d1','t1')` shape.
- [ ] **Step 2: Run** `npx jest src/navigation/profilePick.test.ts src/navigation/editDiveLink.test.ts` — expect FAIL.
- [ ] **Step 3: Implement** — module state, docblock pointing at `placePick.ts` for why.
- [ ] **Step 4: Run** — expect PASS.
- [ ] **Step 5: Commit** — `"Hand a read file to the Add profile page (#25)"`

---

### Task 6: The way in — the record sheet's new action and its refusals

**Files:**
- Create: `src/platform/notify.ts`, `src/platform/notify.web.ts`
- Modify: `src/screens/DiveDetailScreen.tsx` (`RecordActionsSheet`, the screen), `src/theme/styles.ts` (the sheet's hairline between actions), `src/components/symbolName.test.tsx`, `src/i18n/en.ts`, `src/i18n/cs.ts`
- Test: `src/screens/DiveDetailScreen.test.tsx`

**Interfaces:**
- Consumes: Tasks 3, 4, 5.
- Produces:
  - `notify(args: { title: string; body: string; okLabel: string; action?: { label: string; onPress: () => void } }): void` — native `Alert.alert` (action first, OK as the `cancel` style); web: `window.confirm` when there is an action (runs it on OK), else `window.alert`; a `WebNotifyMatchesNative` type assert as `confirmDestructive.web.ts` has.
  - `export const ADD_PROFILE_GLYPH: PlatformSymbol = { ios: 'chart.xyaxis.line', android: 'show_chart' }` in DiveDetailScreen.tsx.
- [ ] **Step 1: Write the failing tests** (mock `pickImportFile`, `readImportFile`, `checkIdentity`, `openAddProfile`, `notify` as the file already mocks its modules):
  - a dive with no samples: ⋯ → the sheet shows *Add profile from a file* above *Delete dive*; a dive with samples → not shown.
  - press → `pickImportFile` → `checkIdentity(db, id, source, importId)` ok → `openAddProfile` with `{ diveId, source, label, fileName, imported, same:false }`; the sheet closes.
  - `'cancelled'` → nothing; `unrecognised` → `notify` with the *not an export* title; `unreadable` → *couldn't read*; `heldBy` d47 → `notify` naming *#47* and the dive's date and site, whose action pushes `/dive/d47`; `otherFile` → its sentence; `gone` → nothing opened.
  - `symbolName.test.tsx`: pin `['record sheet’s add profile', ADD_PROFILE_GLYPH, 'show_chart']` in the census.
- [ ] **Step 2: Run** `npx jest src/screens/DiveDetailScreen.test.tsx src/components/symbolName.test.tsx` — expect FAIL.
- [ ] **Step 3: Implement** — `RecordActionsSheet` gains `onAddProfile?: () => void` (absent = not drawn) and draws the hairline its docblock reserves once an action stands above *Delete*; meta line from `importerLabels()` (*a dive computer's export · Suunto JSON*). Strings (en / cs) from the board: `detail.addProfile` *Add profile from a file* / *Přidat profil ze souboru*; `detail.addProfileMeta` *a dive computer’s export · {{formats}} JSON* / *export z počítače · {{formats}} JSON*; alerts `addProfile.alreadyTitle` *This profile is already on dive #{{number}}* / *Tento profil už má ponor #{{number}}*, `addProfile.alreadyBody` *{{date}} · {{site}}. If that dive is a duplicate, delete it and try again.* / *{{date}} · {{site}}. Pokud je ten ponor duplikát, smažte ho a zkuste to znovu.*, `addProfile.showDive` *Show dive #{{number}}* / *Zobrazit ponor #{{number}}*, `addProfile.notExportTitle` *Not a dive computer export* / *Tohle není export z počítače*, `addProfile.notExportBody` *Ponor reads the JSON a {{formats}} app exports. Check you picked the right file.* / *Ponor čte JSON, který exportuje aplikace {{formats}}. Zkontrolujte, že jste vybrali správný soubor.*, `addProfile.unreadableTitle` *Couldn't read this file* / *Tento soubor se nepodařilo přečíst*, `addProfile.otherFileTitle` *This dive came from another file* / *Tento ponor pochází z jiného souboru*, `common.ok` if missing. Update the sheet's docblock (it says Delete stands alone).
- [ ] **Step 4: Run** — expect PASS; then the four CI checks.
- [ ] **Step 5: Commit** — `"Dive detail: Add profile from a file in the record sheet (#25)"`

---

### Task 7: The *Add profile* page — profile, measured values, and saving

**Files:**
- Create: `src/screens/AddProfileScreen.tsx`, `src/app/dive/[id]/profile.tsx`
- Modify: `src/theme/styles.ts`, `src/i18n/en.ts`, `src/i18n/cs.ts`
- Test: `src/screens/AddProfileScreen.test.tsx`

**Interfaces:**
- Consumes: Tasks 1, 2, 4, 5; `DepthProfile` (`src/components/DepthProfile.tsx`); `useDives` (`numbers`, `dives`), `useUnitSystem`; `assignDiveNumbers` (`src/domain/diveNumber.ts`); `formatDepth`, `formatDuration`, `formatTemperature`, `formatDiveDate` (`src/format/display.ts`).
- Produces: `AddProfileScreen({ diveId, token }: { diveId?: string; token?: string })`; the route reads `id` and `token` like `fill.tsx`. Task 8 adds the cylinder groups to this screen.
- [ ] **Step 1: Write the failing tests** (mock `useDives`, `useUnitSystem`, `attachProfile`, `pendingProfile`/`forgetProfile`, `expo-router`; the `suunto-d5` fixture parsed for `imported`):
  - title *Add profile*, sub-line *Dive #131 · {{date}} · from {{device}}* (`importDevice`, else the importer label); the profile card renders from `imported.series`; a file with `series:null` renders no card.
  - *Will change* lists time, max depth, duration with *yours: …* under each; *Will be filled in* lists the fills; a group with nothing is absent.
  - metric 24.33 m vs 24.3 m → no max-depth row; imperial (`useUnitSystem` → `'imperial'`) equal feet → no row, and listed rows read in ft/°F (Review Focus 1).
  - a different date: the notice shows and *Date* is the first *Will change* row.
  - time filled on an untimed day ahead of an untimed hand-ordered sibling → the line *This makes it dive #130.*; no line when the number holds.
  - `same: true` → only the card, the line *This file's values are already on this dive.* and the button; pressing calls `attachProfile` with `patch: null`.
  - *Add profile* → `attachProfile(db, id, { source, importId, patch: mergedPatch(…), series })` then `router.back()`; a second press before it resolves calls it once (Review Focus 2); a rejection shows *Couldn't save. Try again.* and stays; `refusal: gone` → `notify` + back (Review Focus 3); `heldBy` → the Task 6 alert.
  - an unknown token → `router.back()` and no write (Review Focus 5); unmount calls `forgetProfile(token)`.
- [ ] **Step 2: Run** `npx jest src/screens/AddProfileScreen.test.tsx` — expect FAIL.
- [ ] **Step 3: Implement** the screen (form chrome: `‹ Cancel` head, cluster labels, form rows, the inverted save bar — reuse the form's and Fill-in page's styles). Equality at display: drop a `MeasuredChange` whose two values format to the same string in the diver's units. Number line: `assignDiveNumbers` over `dives` with this dive replaced by the patched one, compared with `numbers.get(id)`. New styles: `changeValueYours` (mono 11 muted under the value), `profileNotice` (`surface` card, radius 12, ink info glyph 20). Strings live under a new `addProfile` namespace (`profile.*` is taken by the profile's readout). Strings (en / cs): `addProfile.title` *Add profile* / *Přidat profil*; `addProfile.sub` *Dive #{{number}} · {{date}} · from {{device}}* / *Ponor #{{number}} · {{date}} · ze {{device}}*; `addProfile.changes` *Will change* / *Přepíše se*; `addProfile.fills` *Will be filled in* / *Doplní se*; `addProfile.yours` *yours: {{value}}* / *vaše: {{value}}*; `addProfile.becomes` *This makes it dive #{{number}}.* / *Tím se z něj stane ponor #{{number}}.*; `addProfile.otherDay` *This file is from {{file}}, the dive from {{dive}}. Check it is the right file.* / *Soubor je z {{file}}, ponor z {{dive}}. Zkontrolujte, že je to ten správný soubor.*; `addProfile.stays` *Site, buddy, notes, gear and the rest stay as you wrote them.* / *Lokalita, parťák, poznámky, výstroj a ostatní zůstanou, jak jste je zapsali.*; `addProfile.already` *This file's values are already on this dive.* / *Hodnoty z tohoto souboru už ponor má.*; `addProfile.save` *Add profile* / *Přidat profil*; `addProfile.saveFailed` *Couldn't save. Try again.* / *Nepodařilo se uložit. Zkuste to znovu.*; `addProfile.goneTitle` *This dive was deleted* / *Tento ponor byl smazán*.
- [ ] **Step 4: Run** — expect PASS; then the four CI checks.
- [ ] **Step 5: Commit** — `"Add profile page: the profile, what the computer measured, and saving (#25)"`

---

### Task 8: The *Add profile* page — gases, cylinders and the computer's settings

**Files:**
- Modify: `src/screens/AddProfileScreen.tsx`, `src/theme/styles.ts`, `src/i18n/en.ts`, `src/i18n/cs.ts`
- Test: `src/screens/AddProfileScreen.test.tsx`

**Interfaces:**
- Consumes: Task 1–2's `proposePairing`, `movePairing`, `settingOffers`, `offerKey`, `mergedPatch`; `formatGasMix`, `formatVolume`, `formatPressure`, `formatPressureRange`, `formatCylinderName`, `formatTankRole` (`src/format/display.ts`).
- [ ] **Step 1: Write the failing tests:**
  - one pairing row per file gas: *Gas 1 · Air*, *transmitter* under it when the gas has pressures, *→ Back gas · 15 l*; under it the pressure row *198 → 62 bar* with *yours: 200 → 50 bar*.
  - tapping a pairing row opens the sheet titled *Gas 3 · EAN80 · goes to* with each cylinder (*gas 1 goes here* meta where held), *Add as a new cylinder*, *Don't use* (checked); choosing a held cylinder moves it and the other gas reads *Don't use*.
  - sidemount, one transmitter: the line *Right keeps your pressures, 200 → 80 bar: the file has one transmitter.*; setting rows labelled *Sidemount · size*.
  - *From the computer's settings* with its line; per offer two pills, the computer's selected (`accessibilityState.selected`), the other *yours* / *assumed* / *Leave empty*; tapping the other selects it, and *Add profile* passes `refused` holding that key (assert through the `patch` handed to `attachProfile`: the cylinder keeps 15 l).
  - an offer whose two values format alike is not drawn.
- [ ] **Step 2: Run** `npx jest src/screens/AddProfileScreen.test.tsx` — expect the new tests to FAIL.
- [ ] **Step 3: Implement** — the pairing sheet in `RecordActionsSheet`'s grammar (`recordSheet*` styles); `valuePill` style (36 tall, radius 999, sans 14 medium for words and tabular figures for values, a mono 11 source word at 0.7; chosen = inverted ink as chips), each pill a `Pressable` with `accessibilityRole="button"` and `selected` state. Strings (en / cs): `addProfile.gas` *Gas & cylinders* / *Plyn a láhve*; `addProfile.gasN` *Gas {{n}}* / *Plyn {{n}}*; `addProfile.transmitter` *transmitter* / *sonda*; `addProfile.dontUse` *Don't use* / *Nepoužít*; `addProfile.addCylinder` *Add as a new cylinder* / *Přidat jako novou láhev*; `addProfile.addCylinderMeta` *a cylinder this dive did not list yet* / *láhev, kterou ponor zatím nemá*; `addProfile.dontUseMeta` *a mix set on the computer, not a cylinder you carried* / *směs nastavená v počítači, ne láhev, kterou jste nesli*; `addProfile.goesTo` *goes to* / *patří k*; `addProfile.gasHere` *gas {{n}} goes here* / *sem patří plyn {{n}}*; `addProfile.settings` *From the computer’s settings* / *Z nastavení počítače*; `addProfile.settingsNote` *The computer’s value is chosen. Tap yours to keep it.* / *Vybraná je hodnota z počítače. Svou si necháte ťuknutím na ni.*; `addProfile.computer` *computer* / *počítač*; `addProfile.yoursWord` *yours* / *vaše*; `addProfile.assumed` *assumed* / *odhad*; `addProfile.leaveEmpty` *Leave empty* / *Nechat prázdné*; `addProfile.sidemount` *Sidemount · {{field}}* / *Sidemount · {{field}}*; `addProfile.keepsPressures` *{{cylinder}} keeps your pressures, {{range}}: the file has one transmitter.* / *{{cylinder}} si nechá vaše tlaky {{range}}: soubor má jen jednu sondu.*
- [ ] **Step 4: Run** — expect PASS; then the four CI checks.
- [ ] **Step 5: Commit** — `"Add profile page: which gas is which cylinder, and the computer's settings (#25)"`

---

### Task 9: DESIGN.md, the simulator, and the canvas

**Files:**
- Modify: `DESIGN.md`
- [ ] **Step 1: DESIGN.md** — §0.6 (the page, the value pill, the change row, the notice), §3 (the detail's record sheet holds *Add profile from a file*; the *Add profile* page), §6 (`import_*` also written by attaching; one identity may sit on a deleted and a live dive), §7 if its import wording changes, §9 (built; #100 on the shelf), §10: measured values win (reversing the issue's first proposal); one preselection everywhere; the way in is the dive; refusable fills; the import's lookup prefers the live holder; sidemount's second same-mix gas pairs with the partner (Review Focus 4); the builder-check calls in spec §2–§5 marked *(My call)*. No "applied / not applied" status claims about the server.
- [ ] **Step 2: Run** the four CI checks — expect all green.
- [ ] **Step 3: Simulator pass** (iPhone simulator, a dev build of this worktree on its own Metro port, 8082+): copy `src/domain/import/__fixtures__/suunto-d5.json` into the simulator's Files; log a dive by hand on that file's date with different depth/time/a 15 l cylinder; ⋯ › *Add profile from a file*; check the page against board strips 2–6 in dark and light, English and Czech; save; the dive keeps its number and shows the profile; the ⋯ action is gone; Settings › Data import of the same file reports it already there. Screenshots for the PR go on the `pr-screenshots` branch under `issue-25/`.
- [ ] **Step 4: Commit** — `"DESIGN.md: a computer's profile for a dive logged by hand (#25)"`
- [ ] **Step 5: Canvas** — after merge, the b25 board moves from *Work in progress* to page A (*Settled · built in PR #N*), strip 4's settings label redrawn as *Sidemount · size*.

# Log a dive from a place (#157): implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a site's or a centre's sheet on the map, and its page, open the dive form with that place already in it.

**Architecture:** the address carries the place's id (`/dive/new?site=<id>`). The form reads the place once, by the diver's own version, and puts it in its seed together with carry-over, so an untouched form is not dirty. A pure rule says whether the other place carries (100 km).

**Tech stack:** Expo SDK 58, expo-router, React Native, TypeScript, react-hook-form, Drizzle + expo-sqlite, Jest + @testing-library/react-native.

**Spec:** `docs/superpowers/specs/2026-12-24-log-from-place-design.md`

## Global constraints

- **From + nothing changes:** `DiveFormScreen.test.tsx`, `.fill`, `.utc-*` pass unedited, and + reads nothing new.
- **More than 100 km** apart leaves the other place out; exactly 100 km, or either position unknown, carries it.
- The pressed place never wears the return mark. What the site doesn't know stays carried, with its mark.
- Words, exact: `map.logDive` *+ Log a dive* / *+ Zaznamenat ponor*; `map.logDiveAt` *Log a dive at {{name}}* / *Zaznamenat ponor na místě {{name}}*. The pages' button is `dives.logDive`.
- Ink only, no literals: styles and tokens in `src/theme/styles.ts`.
- Every comment this makes false is corrected in the same task.
- Public repo: no artifact links, project URLs or personal data. No attribution lines in commits.
- Each task's own suites and `npm run typecheck` are green before its commit. Before the PR: `npm run typecheck && npm run lint && npm test -- --ci` and the script tests.

## Review focus

1. **The diver touches the form before the place has landed** (a slow phone): what they typed or picked stays, and a place they picked first is not replaced by the pressed one. (Task 3)
2. **A reload on the form in a browser:** the place is still there, and Cancel lands on the place's page. (Tasks 3, 5)
3. **A newer dive arrives by sync while the form is open**, near or far: the other place and the marks follow it, the pressed place stays, and one the diver has changed or cleared does not come back. (Task 3)
4. **The pressed site says nothing, or offers two ways in:** its rows are the last dive's, marked. (Task 3)
5. **The first dive is saved with *your dives* switched off on the map:** the mark stays the catalogue's and so does the sheet. (Task 4)

---

### Task 1: the far rule and the link

**Files:**
- Create: `src/domain/logFromPlace.ts`, `src/domain/logFromPlace.test.ts`, `src/navigation/logDiveLink.ts`, `src/navigation/logDiveLink.test.ts`

**Produces:**
- `FAR_KM = 100`
- `type PlaceToLog = { kind: 'site'; place: DiveSite } | { kind: 'center'; place: DiveCenter }`
- `lastDiveAt(site: Located | null, center: Located | null): MapPoint | null`, `Located = { latitude: number | null; longitude: number | null }`
- `carriesOtherPlace(last: MapPoint | null, pressed: MapPoint | null): boolean`
- `interface PressedPlace { kind: PlaceKind; id: string }`; `logDiveHref(kind: PlaceKind, id: string)` → `{ pathname: '/dive/new', params: { site: id } | { center: id } }`; `pressedPlaceFrom(params: { site?: string | string[]; center?: string | string[] }): PressedPlace | null`

- [ ] **Step 1: Write the failing tests**
  - `lastDiveAt`: the site's point; the centre's with no site; the centre's when the site has no position; null with neither.
  - `carriesOtherPlace`: along the equator from 0°, 0.899° (99.96 km) carries and 0.900° (100.08 km) does not; 179.6° to −179.6° (89 km) carries; null on either side carries.
  - `pressedPlaceFrom`: reads what `logDiveHref` wrote, for both kinds; the first of a repeated param; the site when both are given; null for none and for an empty one.
- [ ] **Step 2: Run them, see them fail:** `npx jest src/domain/logFromPlace.test.ts src/navigation/logDiveLink.test.ts` → *Cannot find module*.
- [ ] **Step 3: Implement**, with `pointOf` (domain/mapSites.ts) and `distanceKm` (domain/geo.ts).
- [ ] **Step 4: Run them, see them pass**, and `npm run typecheck`.
- [ ] **Step 5: Commit:** `The rule and the link for logging a dive from a place (#157)`

### Task 2: reading the place

**Files:**
- Create: `src/db/usePlaceToLog.ts`, `src/db/usePlaceToLog.test.tsx`

**Produces:** `usePlaceToLog(from: PressedPlace | null, last: Pick<Dive, 'siteId' | 'centerId'> | null | undefined): { ready: boolean; pressed: PlaceToLog | null; carriesOther: boolean }`. `last` is `undefined` until the dives read has answered and `null` for a diver with none.

One-shot reads (`getDiveSite`, `getDiveCenter`), not live ones: the form decides once on them, and a row changing under a half-filled form must not move it. Keyed on the four ids; an answer for another key is no answer. A read that fails is a place that is not there.

- [ ] **Step 1: Write the failing tests** (`getDiveSite`/`getDiveCenter` mocked): `from: null` is ready at once and reads nothing; not ready while `last` is `undefined`; ready with the site and `carriesOther: false` over a last dive 200 km away; the last dive's centre is what is measured when its site has no position; an unknown id is ready with `pressed: null`; a rejected read likewise; after `last` changes it is not ready until the new answer, and a late answer to the old key is dropped.
- [ ] **Step 2: Run, see them fail.** `npx jest src/db/usePlaceToLog.test.tsx`
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run, see them pass**, with `src/db/placeReads.test.ts` and typecheck.
- [ ] **Step 5: Commit:** `Reading the place a dive is logged from (#157)`

### Task 3: the form opens with the place

**Files:**
- Modify: `src/screens/DiveFormScreen.tsx` (props; `SeedState`; `seedStateFor`; the reseed gate; `pairedSiteRef`; `onValid`; `CancelControl`), `src/app/dive/new.tsx`, `src/navigation/leaveScreen.ts` (`backToPlace`'s docblock)
- Test: create `src/screens/DiveFormScreen.place.test.tsx`

**Consumes:** Tasks 1 and 2. **Produces:** `DiveFormScreenProps.from?: PressedPlace | null` (create mode only).

How the seed takes it (`seedStateFor`, create mode):
- Carry-over first; when `carriesOther` is false the other pair (`centerId`/`centerName` or `siteId`/`siteName`) is blank before the marks are computed.
- The pressed pair over it, unmarked. `inherited` stays carry-over's own three columns, so clearing the site falls back to them.
- A pressed site's `siteDefaultFills(site, inherited, none)` go into the values whatever the diver has touched, so a reseed never moves a row they left alone. The marks and `fromSite` follow the pick's rule for rows they have not touched, until they change the site; from then on the pick's own bookkeeping passes through.
- The salinity a gesture decided (`salinityPin`) still wins.
- `SeedState` gains `place` (what is in this seed) and `placeKey` (the scalar the gate compares). The gate opens only when `ready`; the first seed before that is the blank one. A place the diver already picked when it lands keeps the pressed one out for good.
- `pairedSiteRef` holds the pressed site while the form is at it, for a water-body tap.

- [ ] **Step 1: Write the failing tests** in `DiveFormScreen.place.test.tsx` (mocks as in `.fill.test.tsx`, plus `getDiveCenter`):
  - from a site: *Site* reads its name with no mark; the last dive's centre is carried with its mark; from a centre, the mirror.
  - the same site as the last dive: no mark on it.
  - 200 km away: from a site *Centre* reads *Not set*, with no *cleared*; from a centre *Site* does, while *Water & entry* still carries with marks.
  - no dive before: the place alone, nothing marked. An unknown id: what + gives.
  - the site's water, salinity and its one way in over the carried ones, unmarked; a site with two ways in, and one that says nothing, leave the carried ones marked.
  - clearing the site puts the three rows back to the last dive's, marked; picking another place, then a newer dive landing, does not bring the pressed one back; a newer far dive takes its centre away and keeps the site.
  - before the place has landed: a typed buddy stays; a site picked meanwhile stays, with its own water.
  - a water body tapped at the pressed site takes the site's own salinity for that water.
  - leaving an untouched form is not held back; after a typed value it is.
  - Save stores `siteId`, `siteName`, the carried centre and the site's three columns.
  - Cancel and Save go back; with nothing beneath they replace to `/site/<id>` and `/center/<id>`; an unknown id to `/`.
  - Czech: the place's name and *Nevyplněno* for the far one.
- [ ] **Step 2: Run, see them fail.** `npx jest src/screens/DiveFormScreen.place.test.tsx`
- [ ] **Step 3: Implement**, and pass `pressedPlaceFrom(useLocalSearchParams())` from the route.
- [ ] **Step 4: Run all five form suites and typecheck; all green with the four old files unedited.**
- [ ] **Step 5: Commit:** `The dive form opens with the place it was opened from (#157)`

### Task 4: the pill on the map's sheet

**Files:**
- Modify: `src/screens/MapScreen.tsx`, `src/theme/styles.ts` (`mapSheetActions`, the row), `src/i18n/en.ts`, `src/i18n/cs.ts`
- Test: `src/screens/MapScreen.test.tsx`

- [ ] **Step 1: Write the failing tests**
  - a site not dived, a dived place and a centre each draw *+ Log a dive* after their page's pill, announced *Log a dive at <name>*, and push `logDiveHref` with the row's id; no › on it.
  - after the first dive at a site with its sheet open, the sheet stays and is the diver's own (*1 dive*), and the mark selected is `mine`; with *your dives* off it stays the catalogue's; a site that goes away still closes its sheet.
  - the row wraps rather than running out (`flexWrap: 'wrap'`); Czech.
- [ ] **Step 2: Run, see them fail.** `npx jest src/screens/MapScreen.test.tsx`
- [ ] **Step 3: Implement.** The selection moves where it is let go of today (`selected !== null && chosenMark === undefined`): a `community` key's `catalogueSiteIdentity` among the `mine` marks, else `null`.
- [ ] **Step 4: Run, see them pass**, with `src/theme` and `src/i18n` suites and typecheck.
- [ ] **Step 5: Commit:** `Log a dive from a place's sheet on the map (#157)`

### Task 5: the button on the two pages

**Files:**
- Modify: `src/screens/DiveSiteScreen.tsx`, `src/screens/DiveCenterScreen.tsx`
- Test: `src/screens/DiveSiteScreen.test.tsx`, `src/screens/DiveCenterScreen.test.tsx`

- [ ] **Step 1: Write the failing tests**, for each page: *Log a dive* in the footer pushes `logDiveHref`; the same for a public place, one in review, one only on this phone and a guest; while picking there is only *Use this …*; not found and not yet read draw neither; a request lost to a reload gives *Log a dive*.
- [ ] **Step 2: Run, see them fail.**
- [ ] **Step 3: Implement:** the footer always, its button by `picking`; the scroll's foot is 24 always.
- [ ] **Step 4: Run, see them pass**, with typecheck. Any older test that counted the page's buttons or its foot is changed for that reason only.
- [ ] **Step 5: Commit:** `Log a dive from a site's or a centre's page (#157)`

### Task 6: records and the look

**Files:** `DESIGN.md` (§0.6, §2.1, §3, §4.1's table if it lists the links, §10)

- [ ] **Step 1:** §2.1 the exception for a far place; §0.6 the pill and the button at a place's foot; §3 the sheet; §10 the entry (two controls, 100 km, what was not picked, why the place is in the address). `node --test` for the design-doc scripts if they read it.
- [ ] **Step 2:** all of CI's checks, in parallel.
- [ ] **Step 3:** simulator, light and dark, English and Czech: map → form → Cancel and Save; both pages; near and far. Browser: a reload on the form, a wide window's card.
- [ ] **Step 4: Commit:** `DESIGN.md: logging a dive from a place (#157)`

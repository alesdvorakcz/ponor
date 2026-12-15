# A centre's page lists your dives as a site's page does: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A centre's page shows the two latest dives with the centre and a row to a page of them all, as a site's page does. It has no line at no dives.

**Architecture:** The site page's *Your dives here* section and `SiteDivesScreen`'s body become two shared components in `src/components/place/`. The site and centre screens each keep their own lookup and not-found states. A new route, `/center/[id]/dives`, re-exports the new `CenterDivesScreen`.

**Tech Stack:** Expo + TypeScript, expo-router, React Native Testing Library (Jest), i18next (en + cs).

**Spec:** `docs/superpowers/specs/2026-12-15-centre-dives-design.md`

## Global Constraints

- **Shown dives:** `DIVES_SHOWN` (2) and `showsAllDivesRow` from `domain/sitePage.ts`, never a new number.
- **The line under the name:** absent at no dives through `diveSummaryShown`.
- **Styles:** no new style or colour literal; the site page's styles only (`siteSectionTitle`/`centerSectionTitle`, `allRow`, `allRowLabel`, `siteDivesHead`, …).
- **Words, English:** *Your dives with them · {{count}}*, *All {{count}} dives with them* (one dive: *{{count}} dive with them*), page title *Your dives with them*.
- **Words, Czech:** *Vaše ponory · {{count}}*, *Všech/Všechny {{count}} ponorů/ponory s nimi* (one dive: *{{count}} ponor s nimi*), page title *Vaše ponory*.
- **Under `src/app/`:** no test.

## Review Focus

- **A centre that had dives, after they are all deleted:** the section, its title and the line all go; nothing says *0 dives*. Test in Task 2.
- **Exactly two dives, or exactly three:** two rows and no *All* row; then two rows and *All 3*. Test in Task 1.
- **A cold link to `/center/[id]/dives` for a centre this phone does not hold, or before the catalogue answers:** *not found* only once it has looked; nothing while pending; the read error when the read failed. Test in Task 3.
- **The site page after the extraction:** its tests pass unchanged, Czech included. Task 1 runs them.
- **An OpenStreetMap centre:** its credit is still at the page's foot once the `FlatList` goes. Test in Task 2.

---

### Task 1: The shared section and page, used by the site's pages

**Files:**
- Create: `src/components/place/PlaceDivesSection.tsx`, `src/components/place/PlaceDivesPage.tsx`
- Create: `src/components/place/PlaceDivesSection.test.tsx`
- Modify: `src/screens/DiveSiteScreen.tsx` (*Your dives here* block), `src/screens/SiteDivesScreen.tsx` (body)
- Modify if its file rules ask: `src/theme/pressableParity.test.ts`

**Interfaces:**
- Produces: `PlaceDivesSection({ dives, numbers, shapes, scheme, units, styles, title, allLabel, allHref })`. It draws nothing for no dives. `allHref` is pushed by its *All* row. A row pushes `/dive/<id>`.
- Produces: `PlaceDivesPage({ title, name, dives, numbers, shapes, logbookError, onBack })`. It draws the whole screen: *Back*, the heading, the name line, the error line and the rows.

- [ ] **Step 1: Write `PlaceDivesSection.test.tsx`.** Three tests:
  - no dives: nothing is drawn;
  - two dives: two rows, and `queryByText('All 2 dives here')` is null;
  - three dives with `allLabel` *All 3 dives here*: two rows, the label shown, and pressing it calls `router.push('/site/s1/dives')`.
- [ ] **Step 2: Run it.** `npx jest src/components/place/PlaceDivesSection.test.tsx`. It fails, because the module is missing.
- [ ] **Step 3: Write both components** from the code they replace. `DiveSiteScreen` and `SiteDivesScreen` draw them, and their behaviour does not change.
- [ ] **Step 4: Run the tests.** `npx jest src/components/place src/screens/DiveSiteScreen.test.tsx src/screens/SiteDivesScreen.test.tsx src/theme/pressableParity.test.ts`. All pass.
- [ ] **Step 5: Commit.** *The site's dives section and page, shared (#166)*.

### Task 2: The centre's page ends as a site's does

**Files:**
- Modify: `src/screens/DiveCenterScreen.tsx`, `src/screens/DiveCenterScreen.test.tsx`
- Modify: `src/i18n/en.ts`, `src/i18n/cs.ts` (`centre.yourDivesWithThemCount`, `centre.allDivesWithThem_*`, `centre.yourDivesWithThem`; `place.yourDives` goes if unused)

**Interfaces:**
- Consumes: `PlaceDivesSection` (Task 1).
- Produces: the *All* row pushes `/center/<id>/dives`.

- [ ] **Step 1: Change the centre tests.**
  - *says 0 dives rather than nothing at all* becomes *says nothing about dives at a centre never dived with*: no `0 dives`, no `Your dives`.
  - Add *shows the two latest dives and a row to all seven*: rows #128 and #127 only, *All 7 dives with them*, and a press pushes `/center/<id>/dives`.
  - Add *shows no All row for two dives*.
  - Add *says nothing about dives once the last is deleted*: rerender from one dive to none.
  - Add *names the section and its row in Czech*: *Vaše ponory · 7* and *Všech 7 ponorů s nimi*.
  - Every test that counted all the rows is rewritten to the two shown and the *All* row; none is dropped.
  - The OpenStreetMap credit test still passes.
- [ ] **Step 2: Run them.** `npx jest src/screens/DiveCenterScreen.test.tsx`. The new and changed tests fail.
- [ ] **Step 3: Change `DiveCenterScreen`.**
  - A `ScrollView` takes the `FlatList`'s place, with `centerScroll` and `centerContent` and the same bottom inset.
  - `PlaceDivesSection` comes after *Services*.
  - `CreditLines` stays at the foot.
  - `summary` is null when `!diveSummaryShown(myDives.length)`.
  - The doc comment that defended *0 dives* is rewritten.
  - Add the words.
- [ ] **Step 4: Run the centre tests.** `npx jest src/screens/DiveCenterScreen.test.tsx src/i18n`. All pass.
- [ ] **Step 5: Commit.** *A centre's page shows its two latest dives and a row to all of them (#166)*.

### Task 3: The page of every dive with a centre

**Files:**
- Create: `src/screens/CenterDivesScreen.tsx`, `src/screens/CenterDivesScreen.test.tsx`, `src/app/center/[id]/dives.tsx` (a bare re-export with the route's doc comment, as `src/app/site/[id]/dives.tsx`)
- Modify: `src/navigation/rail.test.ts` (`KEEPS_NEW_DIVE` gains `'center/[id]/dives'`), `src/theme/pressableParity.test.ts` if its file rules name list screens

**Interfaces:**
- Consumes: `PlaceDivesPage` (Task 1), `divesWithCenter`, `useDiveCenters`.
- Produces: `export default function CenterDivesScreen({ id }?: { id?: string })`. It reads `id` from the route when it has no prop.

- [ ] **Step 1: Write `CenterDivesScreen.test.tsx`.**
  - *lists every dive with the centre and no other*: three with the centre, one with another; three rows.
  - *titles the page Your dives with them, with the centre's name under it*.
  - The three states, by `SiteDivesScreen.test.tsx`'s own tests, for a centre: pending says nothing; resolved without the centre says `centre.notFound`; a read error says `catalogueUnreadable()`.
  - *goes back to the centre on a cold link*: `canGoBack` false, so `router.replace('/center/nautica')`.
  - *in Czech*: the heading *Vaše ponory*.
- [ ] **Step 2: Run it.** `npx jest src/screens/CenterDivesScreen.test.tsx`. It fails, because the module is missing.
- [ ] **Step 3: Write `CenterDivesScreen` and the route.**
- [ ] **Step 4: Run the tests.** `npx jest src/screens/CenterDivesScreen.test.tsx src/navigation/rail.test.ts src/theme/pressableParity.test.ts`. All pass.
- [ ] **Step 5: Commit.** *The page of every dive with a centre (#166)*.

### Task 4: Records and CI's checks

**Files:**
- Modify: `DESIGN.md` §0.6 (site and centre pages: the centre's page ends as a site's does; no line at no dives) and §10 (the owner's call of 2026-12-15, what was dropped and why, #196)

- [ ] **Step 1: Write both DESIGN.md passages.**
- [ ] **Step 2: Run CI's own checks** (`.github/workflows`: typecheck, lint, the full Jest suite). All pass.
- [ ] **Step 3: Check it in the app.** A centre with three dives or more, dark and light, English and Czech.
- [ ] **Step 4: Commit.** *DESIGN.md: a centre's page lists your dives as a site's does (#166)*.

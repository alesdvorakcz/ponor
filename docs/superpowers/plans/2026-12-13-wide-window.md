# Ponor in a wide window (#143) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** From a window 900 wide, in a browser and on an iPad held sideways, the four tabs are a rail on the left of every page, pages keep to a 640 column or two columns, and nothing half-written is lost when the window changes.

**Architecture:** One pure function turns the window into a layout (wide, rail, pane). The rail is drawn by the root layout beside the root `Stack`; the tab navigators stay and hide their bar. Pages keep their components: shared styles gain the column, and Dives, the dive, Stats, the empty logbook, the map's sheet and the five sheets place the same parts differently when there is room.

**Tech Stack:** Expo SDK 58, expo-router 58 (native tabs, js tabs), React Native 0.88 / react-native-web, react-native-safe-area-context 5.11, Jest (jest-expo).

**Spec:** `docs/superpowers/specs/2026-12-13-wide-window-design.md` (approved 2026-12-13). The canvas board `b143` is the look.

## Global Constraints

- One branch `issue-143-wide-window`, one PR whose body says `Closes #143`. The repo is public: no artifact link, project URL, key or real dive in code, tests or commits. No attribution lines.
- Numbers: wide from **900**; rail **220** from **1,100**, **72** from 900; list **372**; column **640**; two columns from a pane of **880** in a wide window, up to **924** (Stats) and **912** (a dive); empty logbook **892**; map card **372** × at most **420**, **24** from the corner; sheets' card **400**. On a device the rail also needs the window wider than tall.
- A phone is unchanged: below 900 (and up to 640 wide) every screen renders exactly what it renders today.
- No new colour, no new word (DESIGN.md §0.1; the rail's button says the form's own title). Every `Pressable` uses `pressedStyle`; 48 dp floor (§0.5). Styles from token names in `src/theme/styles.ts`.
- No screen unmounts because the window changed.
- No test file under `src/app/` (expo-router sweeps it). A test that prints to `console.error` fails.
- CI's checks: `npm run typecheck && npm run lint && npm test -- --ci` and the `node --test` line in `.github/workflows`.

## Review Focus

1. **A low window** (a laptop with a half-height browser, 1,280 × 420): the rail's four tabs and *New dive* are all reachable — the rows scroll, the button stays — Task 3 "the rows scroll above the button".
2. **A double press on *New dive*** opens one form — Task 3 "two presses open one form".
3. **A page the rail does not know** (a mistyped address, the sitemap): a rail with Dives marked, no crash — Task 2 "an unknown page is Dives".
4. **Large text** on an iPad: a tab's word grows without being cut and the row grows with it — Task 3 "the rows have a floor, not a height".
5. **A dive arrives from another device** at the top of the list while a pressed dive is open: the pressed one stays — Task 5 "a newer dive does not take the pane from a pressed one".

---

### Task 1: The window's layout

**Files:** Modify `src/hooks/useWideLayout.ts`, `src/hooks/useWideLayout.test.ts`.

**Interfaces — Produces:**
```ts
export const WIDE_FROM = 900, RAIL_FULL_FROM = 1100, RAIL_WIDTH = 220, RAIL_NARROW_WIDTH = 72,
  LIST_WIDTH = 372, PAGE_COLUMN = 640, TWO_COLUMNS_FROM = 880;
export type Rail = 'none' | 'narrow' | 'full';
export interface WindowLayout { wide: boolean; rail: Rail; /** what the rail leaves */ pane: number }
export function windowLayout(width: number, height: number, browser: boolean): WindowLayout;
export function fitsTwoColumns(layout: WindowLayout, besideList?: boolean): boolean; // pane less LIST_WIDTH when beside
export function useWindowLayout(): WindowLayout;
export function useWideLayout(): boolean; // kept: useWindowLayout().wide; isWide kept
```

- [ ] Tests: rail and pane at 899/900, 1,099/1,100 in a browser; on a device 1,210 × 834 → full/990, 834 × 1,210 → none/834/not wide, 1,032 × 1,376 → wide, none, 1,032; 1,080 × 810 → narrow. A sweep 320–2,600 in a browser: `fitsTwoColumns` turns true once, at 952, and beside the list once, at 1,472; false at 880–899.
- [ ] Run red, implement, run green, commit.

### Task 2: What the rail knows and where a press goes

**Files:** Create `src/navigation/rail.ts`, `src/navigation/rail.test.ts`, `src/navigation/openTab.test.tsx` (the real router through `expo-router/testing-library`).

**Interfaces — Consumes:** `TAB_ROUTES` names (`src/navigation/tabs.ts`). **Produces:**
```ts
export type TabName = 'index' | 'map' | 'stats' | 'settings';
export interface RootPage { name: string; state?: { index?: number; routes: readonly { name: string }[] } }
export function railTab(pages: readonly RootPage[]): TabName;
export function railOffersNewDive(pages: readonly RootPage[]): boolean; // pages only; the logbook is AppRail's question
export function onAdmin(pages: readonly RootPage[]): boolean;
export function openTab(tab: TabName, pages: readonly RootPage[]): void;
export function useRootPages(): readonly RootPage[];
```
Page families live in one table keyed by the route's first segment (`dive`, `search`, `pick` → Dives; `site`, `sites`, `center`, `centers`, `regions` → Map; `account`, `gear`, `certification` → Settings); tasks in one list of route names.

- [ ] Tests for `rail.ts`: the open tab of `(tabs)` under pushed pages wins; with no tabs the family answers; *an unknown page is Dives*. A sweep over the files in `src/app` (read from disk): every route outside `(tabs)` and `admin` has a family, and every route is either on the tasks list or on a list of *pages that keep New dive* written in the test. New dive is absent for `[(tabs), dive/new, pick/site, site/[id]]` and present for `[(tabs), site/[id]]`.
- [ ] Tests for `openTab`, against a small tree with a guarded form: from a tab it switches tabs with no new page; from a pushed page it lands on the tab with the page gone; with a dirty form under an open picker the guard is asked once and, refused, both pages stay; the same three with no `(tabs)` underneath, where confirming leaves only the tabs.
- [ ] Run red, implement (`router.navigate` / `router.dismissTo` / one reset of the root stack), run green, commit.

### Task 3: The rail

**Files:** Create `src/components/AppRail.tsx`, `src/components/AppRail.test.tsx`. Modify `src/app/_layout.tsx`, `src/app/(tabs)/_layout.tsx`, `src/app/(tabs)/_layout.web.tsx`, `src/theme/styles.ts` (`adminRail…` → `rail…`, used by `AdminRail` too), `src/navigation/tabs.ts` (one glyph for the rail's rows), `src/db` (one cheap read: is there a dive).

**Interfaces — Produces:** `AppRail({ scheme, rail }: { scheme: ColorScheme; rail: 'narrow' | 'full' })`; `useHasDives(): boolean | undefined` (undefined until read; a live `limit 1` query, not `useDives`).

- [ ] Tests: four rows in `TAB_ROUTES` order with their words, role `tab`, `selected` on the marked one; narrow draws no word but keeps each accessible name; *New dive* pushes `/dive/new`, is absent on a task page, with an empty logbook and before the read; *two presses open one form*; *the rows scroll above the button*; *the rows have a floor, not a height* (`minHeight: 48`, no `height`); Czech words; nothing drawn on `/admin`.
- [ ] Run red, implement. Root layout: a row of `[rail?][container key="pages"]`, the container always there with its own `SafeAreaProvider`; the rail's top from `useSafeAreaInsets({ cornerAdaptation: 'vertical' })`. Tab layouts: `hidden` with `disableHiddenAnimation`; `tabBar` drawing nothing. Run green.
- [ ] `npm run typecheck`, `npm run lint`, commit.

### Task 4: The column

**Files:** Modify `src/theme/styles.ts` (one `pageColumn: ViewStyle = { width: '100%', maxWidth: PAGE_COLUMN, alignSelf: 'center' }` spread into the content containers, pinned bars, docks, headings; exported as `styles.pageColumn` for wrapping a hugging back button), every `src/screens/*Screen.tsx` that needs a wrapper. Create `src/theme/pageColumnParity.test.ts`.

- [ ] Parity test, in `pressableParity.test.ts`' manner (the TypeScript AST over `src/screens/*Screen.tsx`, admin left out): every element a `styles.screen` root holds directly is a scroll view whose `contentContainerStyle` names a style carrying `maxWidth: 640`, or an element whose own style does, or a component listed in the test with its reason (sheets that draw over the page, the map area, the list beside a dive). The list of style names is computed from `makeStyles`, not written down.
- [ ] Run red (it lists every screen), implement screen by screen until it is green. Commit.

### Task 5: Dives, one tree

**Files:** Create `src/domain/openDive.ts`, `src/domain/openDive.test.ts`. Modify `src/screens/DivesScreen.tsx` and its test, `src/screens/DiveDetailScreen.tsx` (`onBack?: () => void`, default `backToDives`), `src/components/DiveRow.tsx` (`selected?: boolean`), `src/theme/styles.ts` (`wideListColumn` 372, `adminList` 360), `src/i18n/en.ts`, `cs.ts` (drop `dives.selectPrompt`).

**Interfaces — Produces:**
```ts
export interface OpenDive { id: string; pressed: boolean; /** its place in the list when last seen */ at: number }
export function openDive(order: readonly string[], last: OpenDive | null): OpenDive | null;
```
Unpressed → the first row. Pressed and still listed → itself. Gone from the list, whoever deleted it → the row now at its place, or the last one, no longer *pressed*.

- [ ] Tests for `openDive`: nothing pressed; pressed first/middle/last then deleted; empty list; *a newer dive does not take the pane from a pressed one*.
- [ ] Screen tests: wide shows the first dive with nothing pressed; the open row is `selected` on `surface`; the capsule has search alone when there is a rail and both without; wide → narrow with a pressed dive shows that dive with *‹ Dives*, whose press returns to the list, and with nothing pressed the list; narrow → wide keeps it; the `SectionList` instance is the same across the change.
- [ ] Run red, implement, run green, commit.

### Task 6: Two columns for a dive and for Stats

**Files:** Modify `src/screens/DiveDetailScreen.tsx` (`besideList?: boolean`), `src/screens/StatsScreen.tsx`, `src/theme/styles.ts`, both tests.

- [ ] Tests: at a pane of 880 the dive's groups sit in two columns in the spec's split and order, and the words on screen equal the one column's, as a sorted list; a dive with none of the left groups stays one column; `besideList` subtracts the list. Stats the same; with no country section the right holds gas alone. At 393 wide both trees equal today's snapshots of words and order.
- [ ] Run red, implement (the same cluster elements, held in variables and placed), run green, commit.

### Task 7: The empty logbook in two halves

**Files:** Modify `src/components/EmptyState.tsx`, its test, `src/theme/styles.ts`.

- [ ] Tests: wide draws the teaching block whole (mark, reasons) beside *Log your first dive*, with *or* and the card only for a guest; nothing pinned; one scroll view holds both halves; narrow is unchanged, trimming included.
- [ ] Run red, implement, run green, commit.

### Task 8: The map's card and the sheets' cards

**Files:** Modify `src/screens/MapScreen.tsx`, `src/components/ActionsSheet.tsx`, `InfoSheet.tsx`, `ConfirmSheet.tsx`, `MapLayersSheet.tsx`, `src/screens/AddProfileGas.tsx`, `src/theme/styles.ts`, their tests.

**Interfaces — Produces:** `useSheetFrame(scheme): ViewStyle | undefined` in `src/components/sheetFrame.ts` — `undefined` narrow, the centred 400 card wide; each sheet composes it after its own style.

- [ ] Tests: wide, each of the five sheets is 400 wide and centred, with the phone's words and buttons in the same order; narrow, its style is today's. The map's place card is 372 wide, at most 420 high, 24 from the left and bottom when wide, with no tab-bar clearance in its list; narrow unchanged; `focusRegion` is untouched.
- [ ] Run red, implement, run green, commit.

### Task 9: On screen

- [ ] `npm run web:export`, `node scripts/web/serve.mjs`, invented dives. Every window of the spec's list, dark and light, English and Czech; the wheel beside the column; Back after the rail; a reload on a site's page and on a form; form → picker → rail, also after a reload. An 11″ iPad both ways with a half-written dive and an open picker; an iPad mini sideways; a 950-wide iPad window; a 13″ upright; an iPhone beside `main`.
- [ ] Every defect found gets a failing test first where Jest can see it, then the fix. Commit.

### Task 10: The record and the PR

**Files:** Modify `DESIGN.md` (§0.6, §3 *Tablets*, §9's #143 line, §10), `README` if it names the layout; the spec where the build departed from it.

- [ ] CI's exact checks, all green, output kept. A whole-branch review by a fresh reviewer; its findings worked in.
- [ ] Rebase on `origin/main`, push, open the PR (`Closes #143`) with screenshots on the `pr-screenshots` branch and a *Needs your call* list.

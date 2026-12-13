# The map's first look (#158) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Map tab opens on the catalogue for everyone, says when the catalogue is still on its way, and shows any place on a sheet before its page.

**Architecture:** Pure rules first (`domain/`), then three small sources of state (stored layers, a position that is never asked for, whether the first download is done), then `MapScreen` on top of them. Both platforms' maps share the new rules through `mapMarks.tsx` and `DiveMapHandle`.

**Tech Stack:** Expo 58, TypeScript, expo-sqlite + Drizzle, expo-location, react-native-maps / MapLibre, i18next, Jest.

**Spec:** [2026-12-13-map-first-look-design.md](../specs/2026-12-13-map-first-look-design.md)

## Global Constraints

- Opening the map never calls `requestLocationPermission`.
- The map waits at most **2 s** for a position. Around the diver reaches the **10th** nearest site, at least **25 km** each way; with fewer than ten sites, **100 km**.
- Centres are drawn from zoom **step 14** while sites are on.
- Stored layers: `settings` key `map_layers`, a JSON list. Absent or unreadable = every kind; unknown words dropped; `[]` kept. A focused map never writes it.
- Colours only from the tokens; styles only in `theme/styles.ts`; every new word in `en.ts` and `cs.ts`.
- No server change, no migration, no native change. Issue, PR and commits are public: no canvas links, no real dives.
- Before a push: `npm run typecheck && npm run lint && npm test -- --ci`.

## Review Focus

1. **A press on a layer before the stored choice has been read**: the press wins and the late read does not undo it. (Task 5)
2. **The position answers after the diver has left the tab, or after the two seconds**: nothing moves, nothing is set. (Task 5)
3. **A sign-out while the map is open** takes the catalogue: the map stays, the line says the download is running, an open sheet about a vanished place closes. (Tasks 5, 6)
4. **A diver near 180° or a pole** (Fiji, Svalbard): the view around them is a valid region and holds the near sites on the other side of the line. (Task 1)
5. **A place with no name, no country or a blank description**: the sheet names it as the rest of the app does and draws no empty line. (Tasks 2, 6)

---

### Task 1: Where the map opens

**Files:** Create `src/domain/mapOpening.ts`, `src/domain/mapOpening.test.ts`.

**Interfaces:**
- Consumes: `distanceKm` (`domain/geo.ts`), `MapPoint`, `MapRegion` (`domain/mapSites.ts`).
- Produces: `openingView(window: { width: number; height: number }): MapRegion`; `aroundRegion(at: MapPoint, sites: readonly MapPoint[]): MapRegion`; constants `EUROPE_AFRICA`, `WORLD`, `NEAREST_SITES = 10`, `NEAREST_KM = 25`, `UNKNOWN_KM = 100`.

- [ ] **Step 1: Failing tests.** `openingView`: 393 × 852 is `EUROPE_AFRICA` (`{25, 20, 110, 120}`), 1280 × 800 is `WORLD`. `aroundRegion`: ten sites 10–100 km east of Prague → every one is in the region and the eleventh at 300 km is not; ten sites within 5 km → half the height is at least 25 km and under 35; three sites → half is 100–120 km; at 18°S 179.9°E with ten sites at 179.9°W → `regionContains` holds them and `longitudeDelta` < 10; at 89°N → latitude ± half delta stays within ±90 and `longitudeDelta` ≤ 360; sites 4,000 km away → `latitudeDelta` ≤ 180.
- [ ] **Step 2: Run** `npx jest src/domain/mapOpening` → FAIL, no module.
- [ ] **Step 3: Implement.** Reach = max(distance to the tenth, 25) × 1.15; degrees from 111.32 km, longitude over cos(latitude), both clamped as `regionFor` clamps.
- [ ] **Step 4: Run** → PASS. **Step 5: Commit** `Map: where it opens around a diver (#158)`.

### Task 2: The lines of the sheet, and the line under the title

**Files:** Modify `src/format/display.ts`, `src/format/display.test.ts`.

**Interfaces:**
- Consumes: `formatSiteRange`, `formatPlaceTokens`, `formatPlaceStateWord`, `formatMarkWord`, `listMark`, `countryName`.
- Produces: `formatSiteGlance(site, system, viewer): string | null`; `formatCenterGlance(center, viewer): string | null`.

- [ ] **Step 1: Failing tests.** `Cyprus · 16–42 m · Wreck · Boat`; Czech `Kypr · 16–42 m · Vrak · Loď`; `unconfirmed · Croatia`; `in review · Czechia`; a code no one can name stays as stored; nothing known → `null`; imperial depth in feet. Centre: `Cyprus · Adonidos 13`; blank address → `Cyprus`; nothing → `null`.
- [ ] **Step 2: Run** `npx jest src/format/display` → FAIL. **Step 3: Implement.** **Step 4:** PASS. **Step 5: Commit** `Map: one line about a place (#158)`.

### Task 3: Centres wait, and a mark comes out from under its sheet

**Files:** Modify `src/domain/mapDrawn.ts`, `src/domain/mapFocus.ts`, `src/components/mapMarks.tsx`, `src/components/DiveMap.tsx`, `src/components/DiveMap.web.tsx` and their tests.

**Interfaces:**
- Produces: `CENTRES_FROM_STEP = 14` (`mapDrawn.ts`); `clearOf(point: MapPoint, camera: MapRegion, size: MapSize, covered: Covered): MapRegion | null` with `interface Covered { height: number; left: number; right: number }` — the covered strip, measured up from the map's bottom edge (`mapFocus.ts`); `DiveMapProps.centresWait?: boolean`; `DiveMapHandle.reveal(point: MapPoint, covered: Covered): void`.

- [ ] **Step 1: Failing tests.** `useMarkLayout` through `DiveMap`: with `centresWait` a centre is not drawn at a 24° region and is at 0.25°; without it, drawn at both; a chosen centre is drawn at 24°. `clearOf`: a point in the top half → `null`; a point under a 300-high strip of a 393 × 691 map → a region whose projection puts it at least 44 above the strip, same `longitudeDelta`, same longitude; a point beside a card (`left 24, right 396`, point at x 700) → `null`; size 0 → `null`. `reveal` moves `__camera` only in the second case.
- [ ] **Step 2–4:** red, implement (`useMarkLayout` gets a fifth argument; `reveal` reads the camera and size the component already holds and calls its own `moveTo`), green on `npx jest src/domain/map src/components/DiveMap`.
- [ ] **Step 5: Commit** `Map: centres wait for a closer zoom, a mark comes clear of its sheet (#158)`.

### Task 4: What the map has to be told

**Files:** Modify `src/db/settings.ts` (+ test), `src/db/syncState.ts` (+ test), `src/platform/location.ts` (+ test), `src/cloud/syncEngine.ts` (+ test). Create `src/db/useMapLayers.ts`, `src/db/useCatalogueDownloaded.ts`, `src/cloud/catalogueDownload.ts` (+ test).

**Interfaces:**
- Produces:
  - `mapLayersQuery(db)`, `readMapLayers(rows: unknown[]): readonly string[] | null` (null = never chosen), `setMapLayers(db, kinds: readonly string[]): Promise<void>`; `useMapLayers(): { stored: readonly string[] | null; resolved: boolean }`.
  - `grantedPosition(): Promise<MapPoint | null>`, `GRANTED_POSITION_TIMEOUT_MS = 2_000`.
  - `downloadFinishedQuery(db)`, `readDownloadFinished(rows): boolean` — either watermark recorded; `useCatalogueDownloaded(): boolean | undefined`.
  - `type CatalogueDownload = 'done' | 'running' | 'failed'`; `useCatalogueDownload(): CatalogueDownload`; `noteDownload(failed: boolean): void`; `SyncEngineDeps.onDownload?: (failed: boolean) => void`.

- [ ] **Step 1: Failing tests.** Layers: round trip, `null` with no row, `null` for `"nonsense"`, for `{}` and for a list with a number in it only the words kept, `[]` kept. Position: `denied`, `undetermined`, `servicesOff`, `unknown` → null with no call to the device; granted → last known; none → a balanced fix; a fix that never comes → null after 2,000 ms; a throwing device → null; `requestLocationPermission` never called in any of them. Watermarks: none → false; guest's → true; account's → true; only a position → false; after `forgetLastPulledAt` → false. Engine: a failed cycle calls `onDownload(true)`; a finished one `(false)`; a page landing after a failure `(false)` before the cycle ends; no backend calls nothing; a keychain that will not answer calls `(true)`. Download: not configured → `done`; finished → `done` even after a failure; unread → `done`; not finished → `running`, after a failure `failed`.
- [ ] **Step 2–4:** red, implement, green on `npx jest src/db/settings src/db/syncState src/platform/location src/cloud`.
- [ ] **Step 5: Commit** `Map: stored layers, a position never asked for, the first download's state (#158)`.

### Task 5: The map opens on the catalogue

**Files:** Create `src/hooks/useOpeningView.ts` (+ test). Modify `src/screens/MapScreen.tsx`, `src/screens/MapScreen.test.tsx`, `src/components/MapLayersSheet.tsx` (docblock only), `src/components/mapMarks.tsx` (glyph), `src/theme/styles.ts`, `src/i18n/en.ts`, `src/i18n/cs.ts`.

**Interfaces:**
- Consumes: everything from Tasks 1, 3, 4.
- Produces: `useOpeningView({ ready, own, sites }: { ready: boolean; own: readonly MapPoint[]; sites: readonly MapPoint[] }): MapRegion | null` — decided once, on the first render with `ready`.

Words (en / cs): `map.downloading` *Downloading dive sites and centres…* / *Stahuji lokality a centra…*; `map.stillDownloading` *{{places}} · downloading…* / *{{places}} · stahuji…*; `map.downloadFailed` *Couldn’t download the dive sites and centres just now. Ponor will try again on its own.* / *Lokality a centra se nepodařilo stáhnout. Ponor to za chvíli zkusí znovu.*; `map.whenCloser` *{{count}} · when you zoom in* / *{{count}} · po přiblížení*.

- [ ] **Step 1: Failing tests** in a new block *the first look*: no dives, no stored choice → every kind on, the region is `openingView`'s, no permission asked; granted at Prague → the region is `aroundRegion`'s; with dives → `regionFor` of the diver's own places although the catalogue is elsewhere; the position answering late or after unmount changes nothing; stored `['mine','community']` → centres off; a press stores the new list, and one made before the read answered is not undone by it; a focused map stores nothing; line `3 sites · 2 centres` with no dives and `1 dive · 3 sites` with a dived one; `running` with nothing → a map, *Downloading…* and no sentence; with some → *… · downloading…*; `failed` → the notice and a map; `failed` with only *Your dives* on → today's sentence; centres' row says *when you zoom in* only while sites are on; the first row draws the mark and no text.
- [ ] **Step 2: Run** `npx jest src/screens/MapScreen src/hooks/useOpeningView` → the new ones FAIL.
- [ ] **Step 3: Implement.** The existing tests keep their world by storing `['mine']`; those about the old opening or the old count are rewritten to the new rule, each named in the commit.
- [ ] **Step 4:** PASS. **Step 5: Commit** `Map: it opens on the catalogue (#158)`.

### Task 6: One sheet for every mark

**Files:** Create `src/components/PlaceSheet.tsx`. Modify `src/screens/MapScreen.tsx`, `src/screens/MapScreen.test.tsx`, `src/domain/mapFocus.ts` (+ test: `focusRegion` always leaves room, so its second argument goes), `src/theme/styles.ts`, both i18n files (`map.centrePage` *Centre page* / *Stránka centra*).

**Interfaces:**
- Produces: `PlaceSheet({ scheme, card, name, figures, line, text, action, onClose, onLayout, children })`, `figures`/`line`/`text` nullable strings, `action`/`children` optional nodes; `focusRegion(point: MapPoint): MapRegion`.

- [ ] **Step 1: Failing tests.** A community mark opens a sheet with its glance, its description at three lines, and *Site page ›* that pushes `/site/<id>`; nothing is pushed by the mark itself. A centre the same with *Centre page ›*. An unnamed site says *Unnamed site*; a blank description draws nothing. Pressing a second mark swaps the sheet. The diver's own sheet says *Egypt*, not *EG*, and lists its dives. A focused centre opens with its sheet up, and its page pill goes back when the map stands over that page. A place that a pull removes closes its sheet. The sheet's layout calls `reveal` with its height.
- [ ] **Step 2–4:** red, implement, green on `npx jest src/screens/MapScreen src/domain/mapFocus src/screens/DiveSiteScreen src/screens/DiveCenterScreen`.
- [ ] **Step 5: Commit** `Map: every mark opens the sheet (#158)`.

### Task 7: The records, and everything CI runs

**Files:** Modify `DESIGN.md` (§0.6, §3, §7, §10 and any line this made false), comments in `src/` that name the old rules.

- [ ] **Step 1:** `grep -n "M3f\|opens a sheet\|catalogue row goes to its page\|opens on the diver" DESIGN.md src -r`, and put each right.
- [ ] **Step 2:** Run `npm run typecheck && npm run lint && npm test -- --ci` → all green.
- [ ] **Step 3: Commit** `DESIGN.md: the map's first look (#158)`.

### Task 8: Looked at, and measured

- [ ] **Step 1:** Simulator of its own, Metro on 8093, a guest with the real catalogue: the spec's list, dark and light, English and Czech. Screenshots with `simctl io` for the PR, invented dives only.
- [ ] **Step 2:** Time from the press on *Map* to the first drawn map with about 8,000 places, `origin/main` against the branch, three runs each.
- [ ] **Step 3:** A browser on `npm run web:export` with a fresh profile: the first visit; the longest blocked stretch while the pages land, against `origin/main`.
- [ ] **Step 4:** A fresh reviewer on the whole branch; fix what holds up; run Task 7's Step 2 again.
- [ ] **Step 5:** Ask the owner before the push and the PR.

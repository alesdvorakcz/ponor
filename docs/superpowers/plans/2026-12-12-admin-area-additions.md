# The admin area, after the walk-through (#56, strips 9–11) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Three additions the owner approved on board b56 (strips 9–11): a turning ring for every wait in the admin area, *Places* opening newest first, and a diver's page listing the places and suggestions they sent.

**Architecture:** A cross-platform `BusyRing` (react-native-svg + `Animated`, still under *Reduce motion*) under `src/components/`, used by two admin components: `AdminWaiting` (a read on its way) and `AdminButton` (an act on its way). Two server reads in file 13 change shape without changing signature (`admin_search_places`, `admin_diver`); `cloud/admin.ts` parses the new fields; `PlacesList` and `DiverPage` render them; the slot context gains `goTo` for a cross-view open with a history entry.

**Tech Stack:** as the main plan `docs/superpowers/plans/2026-12-11-admin-area.md` (Expo SDK 58, expo-router, React Native Web, supabase-js, Jest; plpgsql on the `supabase/tests/run.sh` harness).

**Spec:** `docs/superpowers/specs/2026-12-11-admin-area-design.md`, section *Added after the walk-through (2026-12-12)*. The visual target is board b56's strips 9–11; their drawing code and words are in `/Users/alesdvorak/Sources/logbook/.superpowers/kept/issue-56/canvas/gen56x.py` (functions `ring`, `waiting_centre`, `btn_busy`, `dimmed`, `places_head`, `dated_rows`, `mini_rows`, `_sugg_rows`, `diver_lists`).

## Global Constraints

- Branch `issue-56-admin-area` (PR #149 is open). Commit; never push — the controller pushes.
- The repo is public: no account id, real address, artifact link or Supabase URL anywhere. Test addresses use `example.com` / `example.net` / `example.org`.
- Colour is depth and nothing else (DESIGN.md §0.1): styles in `src/theme/styles.ts` from `src/theme/tokens.js` token names, never colour literals. The ring is ink (`ink` on the ground, the inverted button's label colour on a primary button); its track is the `line` token, or the label colour at reduced opacity on a primary button.
- No server text on screen, no `console` call; refusals mapped by SQLSTATE (`refusalOf`).
- i18n: every string in `src/i18n/en.ts` and `cs.ts` under `admin`, same key sets, Czech *vy*, counts as `{{count, figure}}` with the app's plural forms; the words below are exact.
- SQL rules of file 13 (main plan's Global Constraints): `create or replace function` with unchanged signatures, `security definer`, `set search_path = ''`, fully qualified names, `perform public.require_admin();` first, no new grants needed (same signatures), dates through `public.iso_z(...)`.
- Interactive components live under `src/components/admin/` (or are `BusyRing`, which has no `Pressable`); every `Pressable` uses `pressedStyle`; a row that opens a page carries `RowMark kind="page"`.
- CI's exact checks before the task's last commit: `npm run typecheck && npm run lint && npm test -- --ci`. SQL tasks also: `SECTION=56 supabase/tests/run.sh upgrade supabase/tests/admin.sql` and `supabase/tests/run.sh fresh supabase/tests/admin.sql` (container `ponor-pg56`, port 55456; start it as `supabase/tests/run.sh` documents if it is not running).

## Review Focus

1. **A read that is refused after waiting**: the ring gives way to `AdminLine` with *Try again*, never a ring forever — Task 1, `AdminWaiting` used only while `query.state === 'loading'`; a pane test with a refused read.
2. **Reduce motion switched on while the ring turns**: it stops — Task 1, `useReduceMotion` listens to `reduceMotionChanged`.
3. **A double press on an act**: one call (the existing ref guard), and only the pressed button shows the ring — Task 1, `AdminButton` test with `src/testing/doubleTap.ts`.
4. **Places, nothing typed, chips that match nothing** (no merged centres): an empty line, not the ring — Task 2.
5. **A diver's suggestion whose place is merged or gone, a place with no name**: rows render; a gone place's row does not open — Task 3.

---

### Task 1: The ring — `BusyRing`, `AdminWaiting`, `AdminButton`

**Files:**
- Create: `src/hooks/useReduceMotion.ts`, `src/components/BusyRing.tsx`, `src/components/admin/AdminWaiting.tsx`, `src/components/admin/AdminButton.tsx` (+ tests beside each)
- Modify: `src/hooks/useAdminAct.ts` (+ test), `src/components/admin/AdminDialog.tsx`, `src/theme/styles.ts`, every admin pane and list that shows a loading word or has act buttons: `src/screens/AdminScreen.tsx`, `src/components/admin/{WaitingList,ResearchList,PlacesList,DiversList,MergeChooser,PlaceReview,PlacePage,SuggestionReview,ReportReview,ResearchNote,DiverPage,PlaceEditor,PlacingPane}.tsx` as they apply

**Interfaces:**
- Produces: `useReduceMotion(): boolean` · `BusyRing({ size?: 22 | 18, onAction?: boolean })` (testID `busy-ring`) · `AdminWaiting({ text, top?: number })` · `AdminButton({ kind: 'primary' | 'secondary' | 'text', label, onPress, busy, running, accessibilityLabel? })` · `AdminAct.run(act, name?: string)` and `AdminAct.running: string | null`.

- [ ] **Step 1: Tests first.** `useReduceMotion.test.ts`: true when `AccessibilityInfo.isReduceMotionEnabled` resolves true; flips on a `reduceMotionChanged` event; the listener is removed on unmount. `BusyRing.test.tsx`: renders `busy-ring`; with reduce motion it starts no animation (spy on `Animated.loop` or assert the rotation stays 0). `AdminWaiting.test.tsx`: shows its words and the ring; `accessibilityLabel` is the words. `AdminButton.test.tsx`: `running` → ring before the label, still pressable-disabled; `busy && !running` → disabled and dimmed (style `adminButtonWaiting`); neither → plain; a double press with `doubleTap` makes one `onPress` call when the caller runs through `useAdminAct`. `useAdminAct.test.ts`: `running` is the name passed to `run` while the act is on its way, `null` after it resolves and after it is refused.
- [ ] **Step 2: Run them; they fail.** `npx jest src/hooks/useReduceMotion src/components/BusyRing src/components/admin/AdminWaiting src/components/admin/AdminButton src/hooks/useAdminAct`
- [ ] **Step 3: Build them.** `BusyRing`: react-native-svg, a track circle and an arc of 28 % of the circumference (`strokeDasharray`), round caps, stroke 2.2 at size 22 and 2 at size 18, starting at 12 o'clock; one turn per 900 ms, linear, `Animated.loop` (`useNativeDriver` only where it is supported — not on the web); still when `useReduceMotion()` is true. `AdminWaiting`: fills its parent, a row of ring (22) and the words in the muted text style, 12 px apart, centred across, its top at `top` of the height (0.38 default; lists pass 0.3); `accessibilityLiveRegion="polite"`. `AdminButton`: the three looks the panes already use (`styles.action` / `styles.secondaryAction` / `styles.adminTextAction` with their label styles and `pressedStyle`), the ring (18, `onAction` on primary) 10 px before the word while `running`, opacity 0.35 (new style `adminButtonWaiting`) while `busy && !running`; `disabled={busy}` and `accessibilityState={{ disabled: busy, busy: running }}`. `useAdminAct`: `running` state set with `busy`.
- [ ] **Step 4: Use them.** Every loading word shown while a read is on its way (`admin.gate.checking`, each pane's `*.loading`, a list's first load) becomes `AdminWaiting` — panes at 0.38, lists at 0.3. A refusal keeps `AdminLine` (with *Try again* where it has it). Every act button in the panes becomes `AdminButton`, with `run(fn, '<act>')` and `running={act.running === '<act>'}`; a button that only opens a dialog or a mode (*Merge into…*, *Reject…*, *Hide…*, *Suspend…*, *Edit*) is `running={false}` and dims while another act runs. `AdminDialog`'s confirm is an `AdminButton` with `running={busy}`, its cancel dims. Tests that looked for a loading word as `AdminLine` text keep finding the words.
- [ ] **Step 5: Run the task's tests and CI's checks; they pass.** `npm run typecheck && npm run lint && npm test -- --ci`
- [ ] **Step 6: Commit** — `Admin area (#56): a turning ring for every wait, and an act on its way keeps its word`

### Task 2: Places, newest first

**Files:**
- Modify: `supabase/migrations/20260902091200_admin.sql` (`admin_search_places` and its comment), `supabase/tests/admin.sql`, `src/cloud/admin.ts` (+ `admin.test.ts`), `src/components/admin/PlacesList.tsx` (+ test), `src/i18n/en.ts`, `src/i18n/cs.ts`

**Interfaces:**
- Consumes: `AdminWaiting` (Task 1).
- Produces: `PlaceHit.createdAt: string | null`; `placeKicker(kind, status)` unchanged.

- [ ] **Step 1: SQL test first.** In `supabase/tests/admin.sql`, section 56: with nothing typed (`p_query` null and `''`), hits come newest `created_at` first (ties by kind, then id) and carry `created_at` in `iso_z` form; with a query they still come by folded name; the limit and the status filter hold for both. Run it; it fails.
- [ ] **Step 2: SQL.** When `v_query` is null, the `page` CTE and the `jsonb_agg` order by `created_at desc, kind, id`; otherwise as now. Add `'created_at', public.iso_z(h.created_at)` (select `created_at` in both arms of `hits`). Update the comment above the function. Run both SQL commands; they pass.
- [ ] **Step 3: Jest first.** `admin.test.ts`: `searchPlaces` parses `created_at` to `createdAt` (null when absent or not a string). `PlacesList.test.tsx`: on mount with nothing typed it asks the server (blank query) and shows the rows — no hint; while waiting it shows `AdminWaiting` with *Loading the newest places…*; the order line reads *Newest first · the latest 100* with nothing typed and *By name* once a name is typed; a row's kicker is `placeKicker(...) · <short date>` (no date part when `createdAt` is null); 100 hits with nothing typed end in the newest-100 line, 100 hits with a name typed end in today's capped line; no hits shows the empty line, in both languages.
- [ ] **Step 4: Build it.** Remove the blank-query hint branch (and its words if nothing else uses them). The order line sits under the chips in the board's small mono muted style (`places_head` in gen56x.py). Day: `shortDate` from `src/format/adminFormat.ts`.
- [ ] **Step 5: Words.** `admin.places.loadingNewest` *Loading the newest places…* / *Načítám nejnovější místa…* · `admin.places.orderNewest` *Newest first · the latest 100* / *Nejnovější nahoře · posledních 100* · `admin.places.orderByName` *By name* / *Podle názvu* · `admin.places.cappedNewest` *These are the newest 100. Type a name to find an older one.* / *Tohle je nejnovějších 100. Starší místo najdete podle názvu.*
- [ ] **Step 6: CI's checks pass; commit** — `Admin area (#56): Places opens with the newest 100, and each row says the day it was added`

### Task 3: What a diver added

**Files:**
- Modify: `supabase/migrations/20260902091200_admin.sql` (`admin_diver` and the `Diver` comment), `supabase/tests/admin.sql`, `src/cloud/admin.ts` (+ test), `src/screens/AdminScreen.tsx` (`AdminSlotContext.goTo`), `src/components/admin/DiverPage.tsx` (+ test), `src/components/admin/adminFixtures.ts`, `src/i18n/en.ts`, `src/i18n/cs.ts`

**Interfaces:**
- Consumes: `placeKicker` (`PlacesList.tsx`), `AdminWaiting` / `AdminButton` (Task 1), the field labels `SuggestionReview` already shows a field by.
- Produces: `AdminDiverDetail.places: DiverPlace[]`, `.placesTotal: number`, `.suggestions: DiverSuggestion[]`, `.suggestionsTotal: number`, where `DiverPlace = { kind: PlaceKind; id: string; name: string | null; status: 'active' | 'pending' | 'hidden' | 'merged' | 'notAdded' | null; country: string | null; dives: number; createdAt: string | null; mergedIntoName: string | null }` and `DiverSuggestion = { placeKind: PlaceKind; id: string; placeId: string; placeName: string | null; placeStatus: string | null; status: 'open' | 'applied' | 'rejected' | null; fields: string[]; createdAt: string | null }`; `AdminSlotContext.goTo(view: AdminView, item: AdminItemRef): void`.

- [ ] **Step 1: SQL test first.** `admin_diver` returns `places`: the diver's sites and centres not deleted whose status is `active`, `pending`, `hidden` or `merged`, or `private` with `rejected_at` (as `not_added`) — never a plain private one — each `{kind ('site'|'centre'), id, name, status, country, dives, created_at, merged_into_name}`, newest `created_at` first, at most 200, and `places_total` counting all of them; `suggestions`: their `site_edits` and `center_edits`, each `{kind, id, place_id, place_name, place_status, status, fields (the sorted keys of `fields`), created_at}`, newest first, at most 200, and `suggestions_total`. Another diver's places and edits are absent. Run it; it fails.
- [ ] **Step 2: SQL.** Build both arrays in `admin_diver` (same signature); `coalesce(..., '[]'::jsonb)`. Update the comment. Both SQL commands pass.
- [ ] **Step 3: Jest first.** `admin.test.ts`: the four fields parse raggedly (missing arrays → `[]`, totals → the array length, unknown status → null, `centre` → `center`, `not_added` → `notAdded`). `DiverPage.test.tsx`, in both languages: under the record, *Places they added* with its total and up to five rows (kicker `placeKicker(...)` or the not-added kicker, `· <short date>`; name or the unnamed word; sub `country · N dives`, or *into X* for merged), then *Show all N* when there are more, which shows the rest in place and goes; the same for *Suggestions they sent* (kicker `Suggestion · site · waiting · 6 Dec`, the place's name, the fields' labels joined with ` · `); an empty list is not drawn; pressing a place row calls `goTo('places', {kind:'place-page', ...})`; an open suggestion `goTo('waiting', {kind:'suggestion', placeKind, id})`; a decided one `goTo('places', place-page of placeId)`; a not-added place's row and a row whose place is gone (`placeName` and `placeStatus` null) do not open and carry no mark.
- [ ] **Step 4: Build it.** Rows in the board's look (`mini_rows` / `_sugg_rows`: mono kicker, name, mono sub, `RowMark kind="page"` when it opens). `goTo` pushes a history entry (`router.push` to `/admin` with `adminParams(view, item)`) so Back returns to the diver; `open` stays as it is. A field key with no label shows as itself.
- [ ] **Step 5: Words.** `admin.divers.placesAdded` *Places they added* / *Přidaná místa* · `admin.divers.suggestionsSent` *Suggestions they sent* / *Odeslané návrhy oprav* · `admin.divers.showAll` *Show all {{count, figure}}* / *Zobrazit všech {{count, figure}}* (Czech one/few forms *Zobrazit všechny {{count, figure}}*) · `admin.places.kicker.siteNotAdded` *Site · not added* / *Lokalita · nepřidaná* · `admin.places.kicker.centreNotAdded` *Centre · not added* / *Centrum · nepřidané* · `admin.divers.suggestionKicker.site` *Suggestion · site* / *Návrh · lokalita* · `.centre` *Suggestion · centre* / *Návrh · centrum* · `admin.divers.suggestionState.open` *waiting* / *čeká* · `.applied` *applied* / *použitý* · `.rejected` *rejected* / *zamítnutý*.
- [ ] **Step 6: CI's checks pass; commit** — `Admin area (#56): a diver's page lists the places and suggestions they sent`

### Task 4: The record

**Files:**
- Modify: `DESIGN.md` (§0.6: the ring and the waiting/act states; §10: one entry for the three additions and the session's rulings), `supabase/README.md` (file 13's line in the table and the *Applying #56* section: re-running file 13 replaces the two reads; never claim what is on the project)

- [ ] **Step 1: Write them**, in the docs' own voice, from the spec's *Added after the walk-through* section.
- [ ] **Step 2: CI's checks pass; commit** — `Admin area (#56): DESIGN.md and the server README for the ring, Places newest first and a diver's lists`

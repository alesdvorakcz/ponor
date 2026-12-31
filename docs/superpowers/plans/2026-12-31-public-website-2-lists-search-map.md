# The public website, second part: the lists, the search and the map (#181): implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** somebody without an account finds a dive site on `ponor.app` by region, by country, by name or on a map, and lands on its page.

**Architecture:** new routes in `website/`, each made by the Worker from one or two of the five functions already on the server (file 16; no new SQL). One compact file, `/places.json`, feeds the map and the suggestions in the browser. The drawn world is an outline that is a file of ours, with the marks written into the page.

**Tech stack:** as built: React Router 8.5 on a Cloudflare Worker, React 19.3, Vite 8, MapLibre 6, TypeScript 6, Vitest 5. No new package.

**Spec:** `docs/superpowers/specs/2026-12-24-public-website-design.md` · **Looks:** board b181, strips 5a, 5b, 5c, 6a, 6b (picks 5 B and 6 B); kit `.superpowers/kept/issue-181/canvas/front/`.

## Three pull requests instead of one

The design has the other pages and the switch of `ponor.app` in one pull request. They are split, so that the switch is small enough to be read whole:

| | What | On `ponor.app` after it |
|---|---|---|
| **A** (task 1) | The app waits for the place a link names | *Log a dive here* works for somebody who has never opened the app |
| **B** (tasks 2–9) | Site pages, regions, countries, search, map | Each at its own address. `/` still opens the app |
| **C** (its own plan, after B) | The front page, the sitemap, the switch of `/`, the redirects for `/mail/*` and `/admin` | The website has the root |

A comes before B because B is what first puts *Log a dive here* on `ponor.app`. C gets the independent review he was promised. All three say `Part of #181`; none closes it.

## Global constraints

- **Hidden, merged and deleted places never show.** File 16's functions see to it; `search_sites` too. No answer of ours holds `created_by` or `approved_*`: from `search_sites` only the named columns are read.
- **Search engines get the same HTML as everybody.** Search results and `?kind=` carry `noindex`; everything else in this plan is offered.
- Kept 10 minutes by Cloudflare, 24 hours when the server fails, by browsers not at all (`answerHeaders`, as built).
- Only our own scripts run. No `style=` in JSX, no `dangerouslySetInnerHTML`, no cookies.
- Every depth is in ink. Colours are the tokens of `theme.css`, never literals, the drawn world's too.
- The app's words where it has them; the website's own only in `website/app/text.ts`. The app's words must not reach the browser: formatting happens in the Worker.
- Every page is whole without JavaScript. A map, the suggestions and the phone's *Show the list* are what a script adds.
- 100 rows a page. A name in a list is a link to the site's right address (`sitePath`).
- Public repository: no artifact link, project address, key or personal data. Invented places in tests. No attribution lines.
- Before each PR: in the root `npm run typecheck && npm run lint && npm test -- --ci` and the script tests; in `website/` `npm run typecheck && npm test`.

## Needs the owner

| When | What |
|---|---|
| Now | His yes to this plan, and with it to one download into the repository: `ne_110m_land.geojson`, 138 kB, from Natural Earth's own repository on GitHub (public domain). A script turns it into the outline; the download itself is not committed |
| Before task 1's code | A look at a small board: what the app says while the place is on its way |
| After A, after B | The merge |

## Measured on 2026-12-31, with the real catalogue

- **The whole catalogue in the Worker:** parsing 2.3 ms, addresses 1.7 ms, depth ranges 5.9 ms, 14 ms in all on a laptop, first run 32 ms. A Worker is slower, so equal ranges are formatted once (`Map` by the two figures). It runs once in 10 minutes per data centre.
- **The compact file:** 387 kB, 124 kB as sent.
- **The marks of the drawn world:** 1,683 different points at half a pixel, 5 kB as sent. So they stand in the page.
- **Cloudflare takes `/app` out of a route for everything**: a route without a Worker beats a wider one ([routes](https://developers.cloudflare.com/workers/configuration/routing/routes/)), and Wrangler leaves a route it does not know alone. That is C's; nothing here needs it.

## Review focus

1. **An address somebody typed or cut:** `/region/Red-Sea`, `/country/egypt/`, `?page=0`, `?page=99`, `?page=x`, `?kind=nonsense`: one right address or a 404, never an empty list. (Tasks 3, 4)
2. **Two regions whose names give one address:** both regions' sites are on that page, none is lost. (Task 4)
3. **A search for nothing, for a hundred kilobytes, for `%`, `'`, `<script>`, Cyrillic or an emoji:** a page that stands, and the text shown as text. (Task 7)
4. **The map's server or `/places.json` does not answer, or the browser cannot draw:** the page says so and offers the regions and countries; the list on a region's page is untouched. (Tasks 5, 6)
5. **A new visitor presses *Log a dive here*** in a browser that never had the app, signed out, on a slow line, and types something before the place lands: the place arrives and nothing typed is lost. (Task 1)

---

### Task 1: the app waits for the place a link names (pull request A)

Branch `issue-181-wait-for-place`. A board first: the site's page, the centre's page and the dive form's *Site* row while the catalogue downloads, and when that fails; recommended are the Map tab's own sentences (`map.downloading`, `map.downloadFailed`) in place of *Site not found.*, and under the form's *Site* row.

**Files:**
- Modify: `src/db/usePlaceToLog.ts`, `src/screens/DiveFormScreen.tsx`, `src/screens/DiveSiteScreen.tsx`, `src/screens/DiveCenterScreen.tsx`, `DESIGN.md` §0.6, §10
- Test: `src/db/usePlaceToLog.test.ts`, `src/screens/DiveFormScreen.place.test.tsx`, `src/screens/DiveSiteScreen.test.tsx`, `src/screens/DiveCenterScreen.test.tsx`

**Interfaces:**
- Consumes: `useCatalogueDownload(): 'unread' | 'done' | 'running' | 'failed'`
- Produces: `usePlaceToLog(from, last, download: CatalogueDownload)`, whose answer gains `waiting: boolean`: a place was asked for, is not here, and the download is not `done`

- [ ] **Step 1: Board**, on *Work in progress*, dark and light. Wait for his look.
- [ ] **Step 2: Failing tests for the hook:** `asks again when the download is done, and finds the place`; `is ready at once while the download runs, so the form opens`; `stays ready through the second read`; `waiting is false once found, once the download is done, and without a place`; `a place found before the download ends is not asked for again`.
- [ ] **Step 3: Failing tests for the screens:** the form, opened at an unknown site during a download, with a depth typed before the place lands: *Site* fills in and the depth stays; the same with another site picked meanwhile: the pick stays. The two pages: *Downloading…* while `running`, the failure sentence while `failed`, *Site not found.* only when `done`, nothing while `unread`.
- [ ] **Step 4: Run them.** Expected: FAIL.
- [ ] **Step 5: Implement.** `ready` must not fall back to `false` for the second read: the form is half filled by then.
- [ ] **Step 6: Run the suite and lint.** Expected: PASS.
- [ ] **Step 7: Try it** in a clean headless Chrome on an export: `/app/dive/new?site=<a real id>` as a guest fills *Site* by itself.
- [ ] **Step 8: DESIGN.md, commit, PR A.**

### Task 2: what the lists are read from

**Files:**
- Create: `website/app/catalogueLists.ts`, `website/app/catalogueLists.test.ts`
- Modify: `website/test/fakeCatalogue.ts` (answers for `website_index`, `website_places`, `website_search`, `search_sites`, each told by its arguments), `website/app/siteAnswer.ts` (its readers `text`, `figure`, `end`, `word`, `words` move to `website/app/read.ts` and are used by both)

**Produces:**

```ts
interface ListedSite { end: string; name: string | null; altNames: string[]; latitude: number | null; longitude: number | null;
  country: string | null; regionId: string | null; siteTypes: SiteType[]; minDepthM: number | null; maxDepthM: number | null;
  research: ResearchVerdict | null; notice: SiteNotice | null }
interface CatalogueIndex { sites: number; confirmed: number;
  regions: { id: string; name: string; sites: number }[]; countries: { code: string; sites: number; confirmed: number }[] }
readIndex(value: unknown): CatalogueIndex          // countries without a site are left out until centres have pages
readPlaces(value: unknown): ListedSite[]
readFound(value: unknown): { sites: ListedSite[]; more: boolean }   // more: the server stopped at 100
readNear(value: unknown): ListedSite[]             // search_sites' whole rows, by name of column
```

- [ ] **Step 1: Failing tests:** a row in the order of file 16 is read; `0` for other names is none; a damaged row is left out and the rest stands; an answer that is no such thing throws `CatalogueUnavailable`; `readNear` of a row with `created_by` returns nothing of it.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS, `siteAnswer`'s tests too. **Step 5: Commit.**

### Task 3: addresses, words, header and foot

**Files:**
- Create: `website/app/listAddress.ts`, `website/app/regionParts.ts`, tests for both
- Modify: `website/app/text.ts`, `components/Header.tsx`, `components/Footer.tsx`, `components/UnknownPage.tsx`, `components/SourceList.tsx`, `routes/site.tsx`, `styles.css`, `website/test/page.test.ts`

**Produces:**

```ts
listAddress(path: string, asked: { page: number; kind: SiteType | null }): string      // ?kind before ?page; page 1 is not written
readAsked(search: URLSearchParams): { page: number; kind: SiteType | null } | null     // null: a 404
regionsAt(slug: string, regions: CatalogueIndex['regions']): CatalogueIndex['regions'] // every region of that address
countryAt(slug: string, countries: CatalogueIndex['countries']): string | null
inParts(regions): { part: string; sites: number; regions: … }[]                       // empty parts left out
```

- The eight parts and which region is in which: `parts` in the kit's `lists.json`, keyed by the region's address. A region in none is under *More regions*, last.
- Header and foot as in `2cc2367b`: *Map*, *Regions*, *Countries*, *What is Ponor*, the search field, on a phone the lens. `Header` takes `search={false}` for a page with a field of its own. The wordmark stays an `<a href="/">` until C.
- **A site without sources** says *Something wrong? Suggest a correction in the app.* after its facts (open since the first part; about a quarter of the unconfirmed sites). A site known by its position alone has its own sentence and does not get this one.

- [ ] **Step 1: Failing tests:** every address in review focus 1; two regions at one address both come back; all 84 of today's regions are in a part (names in the test, no figures); an unknown one is in *More regions*; the correction sentence stands on a site without sources, once, and not on the bare one.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS. **Step 5: Commit.**

### Task 4: all the regions, all the countries, a region, a country

**Files:**
- Create: `routes/regions.tsx`, `routes/countries.tsx`, `routes/region.tsx`, `routes/country.tsx`, `app/listPage.ts`, `components/PlaceRow.tsx`, `components/ListPage.tsx`, `website/test/lists.test.ts`
- Modify: `routes.ts`, `components/NearList.tsx` (its rows become `PlaceRow`), `text.ts`, `styles.css`

**Produces:**

```ts
interface PlaceLine { path: string; name: string; about: string | null; depth: string | null; end: string | null }
placeLine(site: ListedSite, where: 'none' | 'country' | 'region and country', regionNames: ReadonlyMap<string, string>): PlaceLine
listView(input): { heading, figures, countries, kinds, groups: { title: string | null; note: string | null; lines: PlaceLine[] }[],
  earlier: string | null, next: { path: string; label: string } | null, marks: ListMark[], head: … }
```

- **A region:** *316 sites, 193 of them confirmed*; then its countries with their figures, the most first; the kinds as links with figures; all by name. **A country:** *Confirmed*, then *Not confirmed yet* with the board's sentence. The hundred goes over both groups together.
- A row's mark (*unconfirmed*, *diving prohibited*) is `listMark`'s, as in *Near here*; under *Not confirmed yet* the word is left out.
- **Regions:** the parts of task 3; on a phone each is a `<details>`, closed. **The sentence about sites in no region is counted, not written:** the difference between the two figures of `website_index`, without naming the Maldives as the board does, since that could stop being true. No such site, no sentence.
- **Countries:** by name, a letter over each first one (`foldForMatching`, so *Åland* is under A).
- Titles: *Red Sea: 316 dive sites · Ponor*; a later page adds *page 2* and has its own canonical address. `?kind=` has `noindex` and the plain list as canonical. Breadcrumbs also as structured data.

- [ ] **Step 1: Failing tests**, against the built Worker with the fake catalogue: each page's words and links, without JavaScript; 101 sites are two pages, and the second has one; a kind narrows and the figures on the other kinds stay; every row leads to an address that does not redirect; `noindex` where it belongs and nowhere else; the catalogue down is a 503 that is not kept; a region without a site left is a 404.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS. **Step 5: Commit.**

### Task 5: the map beside a list

**Files:**
- Create: `app/map/baseMap.client.ts`, `app/map/drawPlacesMap.client.ts`, `app/map/placesMapData.ts` with a test, `components/PlacesMap.tsx`
- Modify: `app/map/drawSiteMap.client.ts` (on `baseMap`), `components/ListPage.tsx`, `styles.css`

**Produces:**

```ts
type ListMark = [longitude: number, latitude: number, confirmed: 0 | 1, line: PlaceLine]
openMap(element: HTMLElement, options: { title: string; dark: boolean; signal: AbortSignal; pageScrolls: boolean; camera: … }): Promise<MapLibreMap>
  // the two styles, their own marks hidden, names in our inks, the ten seconds: what drawSiteMap has today
drawPlacesMap(element, marks: readonly ListMark[], options & { onPress(line: PlaceLine | null): void; onView?(inView: PlaceLine[]): void; hash: boolean }): Promise<Drawn>
fitOf(marks): LngLatBounds-like | null             // the short way round the world
```

- The map has every site of the list, not only the hundred on the page. A press opens the card (name, about, depth, *Read about it*); a press elsewhere, or Escape, closes it. The card is in the page and not in the map, so that it is read out.
- On a laptop the map stands still beside the list; on a phone it is a band over it. If it does not come, it says so, as on a site's page.

- [ ] **Step 1: Failing tests** for `placesMapData`: Fiji's sites on both sides of the 180th degree give a narrow frame; one site gives a frame that is not a point; a site without a position is not a mark.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement**, `drawSiteMap` first: a site's page must look as before. **Step 4: Run,** then photograph a site's page and a region's in headless Chrome and WebKit, light and dark, and with `tiles.openfreemap.org` blocked. Expected: no difference on the site's page. **Step 5: Commit.**

### Task 6: `/places.json` and `/map`

**Files:**
- Create: `routes/places[.]json.ts`, `app/placesFile.ts` with a test, `app/placesInBrowser.ts`, `routes/map.tsx`, `components/MapPage.tsx`, `website/test/map.test.ts`
- Modify: `routes.ts`, `text.ts`, `styles.css`

**Produces:**

```ts
// app/placesFile.ts, made by the Worker, read by the browser; everything in it is a word to be shown
interface PlacesFile { regions: [name: string, path: string, sites: number][]; countries: [name: string, path: string, sites: number][];
  kinds: Record<string, string>; sites: [path: string, name: string, others: string[] | 0, lat: number, lon: number, confirmed: 0 | 1, kinds: string[], depth: string | 0, region: number, country: number][] }
placesFile(index: CatalogueIndex, sites: ListedSite[]): PlacesFile
loadPlaces(): Promise<PlacesFile>                  // app/placesInBrowser.ts: one request per visit, asked again after a failure
```

- **The map opens on the whole world**; where it is moved to is in the address after `#`, so *Back* from a site's page finds it where it was. A wheel and one finger move it at once: this page is there for the map.
- **The list:** *N sites on this map*, the kinds, the first hundred in view by name, then *Move closer to see the rest*. The kinds narrow the marks and the list. On a phone the strip under the map and *Show the list*, as drawn.
- **The card** has the kind, the region and the country. The board's year and way in are not in the short row, and one more question per press is not worth them.
- **Without JavaScript**, and when the map or the file does not come: the heading, a sentence, and links to the regions and the countries.

- [ ] **Step 1: Failing tests:** `placesFile` over the fake catalogue; no row carries an id longer than an address's end; the file is kept as a page is; its `Content-Type`; `/map` without JavaScript leads to both lists; **no word of the app that is not in the file is in a script the browser gets** (the test that looks for that, widened to the new routes).
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement,** equal depth ranges formatted once. **Step 4: Run.** Expected: PASS. **Step 5: In headless Chrome:** the world, zoomed to the Red Sea, a mark pressed, the page opened, *Back*; on a phone's width with a finger; with `/places.json` blocked, and then the map's server, the page says so and leads to both lists. **Step 6: Commit.**

### Task 7: the drawn world and the search

**Files:**
- Create: `website/scripts/drawLand.mjs` with a test, `app/world/land.svg` (its output), `app/world/projection.ts` with a test, `components/DrawnWorld.tsx`, `routes/search.tsx`, `app/searchPage.ts`, `website/test/search.test.ts`
- Modify: `routes.ts`, `text.ts`, `styles.css`

**Produces:**

```ts
WORLD = { width: 1152, height: 560, longitude: 11, latitude: 17.5 }      // Mercator, as drawn and as the map
project(longitude, latitude): [x, y] | null                              // null outside the frame
marksPath(points): string                                                // 'M12.5 40h0…', half a pixel, each point once
<DrawnWorld marks={{ confirmed: string; other: string }} label={string} />
```

- `drawLand.mjs <file.geojson>` writes the outline in the same projection, half a pixel, without rings under one pixel. It is a mask over `var(--surface)` in the style sheet, so one file serves both themes.
- `/search?q=`: `website_search` and `website_index` at once. Regions and countries whose name holds the text come first, then the sites; one found by another name says *Also called …* (`alsoCalled`). *N dive sites*, or *The first N dive sites. Add a word to find fewer* when the server stopped at a hundred. The drawn world with the sites found stands beside them on a laptop.
- **Nothing found:** `search_sites` with `p_limit` 5, under *Nothing by that name* · *These are the nearest.* Nothing near either: the board's sentence and *Open the map*. A text whose only finds are dive centres counts as nothing found, until centres have pages.
- **Nothing typed:** the field, and links to the map and both lists. `q` is cut at 100 characters, as the server cuts it. Every answer has `noindex`.

- [ ] **Step 1: Failing tests:** `project` puts Null Island, Prague and Fiji where the board's picture has them, within a pixel; `marksPath` writes a point once; every text of review focus 3; a region's name brings the region first; found by another name; the nearest; nothing; nothing typed; `noindex`; both functions down is a 503.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS; `land.svg` under 40 kB. **Step 5: Look at it** beside the board's strip 6b. **Step 6: Commit.**

### Task 8: what the field offers while somebody types

**Files:**
- Create: `components/SearchField.tsx`, `app/suggest.ts` with a test
- Modify: `components/Header.tsx`, `routes/search.tsx`, `text.ts`, `styles.css`

**Produces:** `suggest(file: PlacesFile, typed: string): { places: …[]; sites: …[] }`, at most 2 regions or countries and 5 sites.

- It is a form that works alone. The script and `/places.json` are asked for when the field takes the focus. Two letters are the least. Arrows, Enter, Escape, and what a screen reader is told follow the ARIA combobox with a list; the last line is *Everything for “red”*, and Enter without a choice goes there too.
- A name matches as in `website_search`: the text anywhere in it or in another name, both folded, names that begin with it first.

- [ ] **Step 1: Failing tests:** *red* gives the region before the sites; accents and capitals do not matter; **everything suggested for a text is on its results page** (over the fake catalogue, for ten texts); one letter gives nothing; keys, in happy-dom.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS. **Step 5: In headless Chrome and WebKit:** by keyboard alone from the header to a site's page; with `/places.json` blocked the form still searches. **Step 6: Commit.**

### Task 9: on `ponor.app`, and pull request B

**Files:**
- Modify: `website/wrangler.jsonc`, `website/scripts/checkPublished.mjs` and its test, `website/test/ponorApp.test.ts`, `.github/workflows/website.yml` (comments), `public/_redirects` (comment), `DESIGN.md` §4, §9, §10, `docs/superpowers/specs/2026-12-24-public-website-design.md` (the three pull requests, the picks, what this plan settled)

- Routes added after `ponor.app/assets/*`: `/site/*`, `/region/*`, `/country/*`, `/regions*`, `/countries*`, `/map*`, `/search*`, `/places.json*`.
- `checkPublished` also walks: `/regions`, the first region on it, the first site on that, each with its canonical address; `/map`; `/search?q=reef`, which must have `noindex`; `/places.json`. `/` must still lead to the app.

- [ ] **Step 1: Failing tests** in `ponorApp.test.ts`: each new address is the website's, with a `?` after it too; `/`, `/app`, `/app/map`, `/mail/x.png`, `/robots.txt`, `/admin` are not; no page leads to an address that is neither.
- [ ] **Step 2: Implement, run everything.** Expected: PASS in both projects.
- [ ] **Step 3: Look.** Headless Chrome and WebKit, 393 and 1280 wide, light and dark, JavaScript off, the map's server blocked; every page beside its strip.
- [ ] **Step 4: DESIGN.md and the spec.** §10: the parts of the world are the website's own list and why; the drawn world; the split in three.
- [ ] **Step 5: One fresh reviewer** over the whole branch; its important findings fixed, each with a test that failed first.
- [ ] **Step 6: Push, PR B.** On its preview, with the real catalogue: 40 random sites are each on their region's page, their country's page and in the search by their name; computing per kind of page (`.superpowers/kept/issue-181/preview/cpu.mjs`), none refused; the first text on a slow phone. The figures go into the spec.
- [ ] **Step 7: After the merge:** the check on `ponor.app` is green, the same 40 sites there; the board's strips move to page H as built.

## Afterwards: pull request C

The front page (strip 4), `/sitemap.xml` and `/robots.txt`, routes without a Worker for `ponor.app/app` and `ponor.app/app/*` **set and checked before** `ponor.app/*` goes to the website, the redirects of `/mail/*` and `/admin`, `www.ponor.app` and `ponor.online`, Search Console. Its plan is written when B is on `ponor.app`, and an independent session reviews it before the merge.

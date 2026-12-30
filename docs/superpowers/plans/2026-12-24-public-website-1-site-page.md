# The public website, first pull request: the server's side and a site's page (#181): implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a dive site's page, whole in the HTML the server sends, on a preview address with the real catalogue, and a measured answer to whether the free plan is enough.

**Architecture:** a folder `website/` with React Router rendering on a Cloudflare Worker. The Worker asks one Supabase function per page, and Cloudflare keeps the finished page for 10 minutes. Rules and words come from the app's `src/domain`, `src/format` and `src/i18n/en`; the website adds only its look and its own sentences.

**Tech stack:** React Router 8.5 (framework mode), React 19.3, Vite 8, `@cloudflare/vite-plugin` 1.72 (2 no longer reads `wrangler.jsonc`), wrangler 4, MapLibre 6, i18next 26, TypeScript 6, Vitest 5. Server: Postgres functions, file 16.

**Spec:** `docs/superpowers/specs/2026-12-24-public-website-design.md`

**This plan covers the first of the design's five pull requests.** Nothing in it changes `ponor.app`. The other pages and the switch, dive centres, the signed-in part and the shared pictures each get a plan of their own, written when the one before has landed. The PR body says `Part of #181`, never `Closes`.

## Global constraints

- **What a guest may not read is never shown:** every function keeps to `status = 'active'` and `deleted_at is null`, and no answer holds `created_by`, `approved_at`, `approved_via`, `rejected_at` or `rejection_note`.
- **Search engines get the same HTML as everybody.** Nothing is added for them, and nothing that is public appears only after a script.
- Kept 10 minutes by Cloudflare, 24 hours when the server fails, by browsers not at all. No stale page while a fresh one is made.
- Only our own scripts run. No `style=` attribute in the website's JSX, no `dangerouslySetInnerHTML`, no cookies, nobody else's script.
- Ink for every depth range; depth colours only on the three single dives in the closing band. Colours come from `src/theme/tokens.js`, never literals. Dark and light follow the browser.
- Metric and English only. The app's words where the app has them (`src/i18n/en.ts`); the website's own live in `website/app/text.ts` alone.
- `website/` has its own `package.json`. The app's Metro, Jest, both TypeScript programs and lint do not walk into it.
- Public repository: no artifact link, project address, key or personal data. Test places are invented. No attribution lines in commits.
- Looks: board b181, strips 1 to 3 (its kit is `.superpowers/kept/issue-181/canvas/`). Where board and spec disagree, the board wins on looks.
- Before the PR: in the root `npm run typecheck && npm run lint && npm test -- --ci` and the script tests; in `website/` `npm run typecheck && npm test`.

## Needs the owner

| When | What |
|---|---|
| Before task 1 | `npx wrangler login` in a terminal, so that a trial Worker can be put on his Cloudflare account and deleted again |
| After task 1, only if it fails | The choice: $5 a month, or another host |
| Before task 6 ends | A look at one new board: the page for an address nobody has |
| Before task 8 | Pasting *Applying #181*; a Cloudflare token that may also edit Workers |

## Review focus

1. **A name with nothing Latin in it** (Cyrillic, Japanese, an emoji): the address is the end alone, `/site/<end>`, and it opens without redirecting to itself. (Tasks 4, 5)
2. **Supabase asleep or slow:** within about 8 s the page says so with *Try again*, and that page is not kept, so trying again works. (Task 5)
3. **A research document that is newer, older or damaged,** or has a source whose address is `javascript:`: the page stands, the damaged part is left out, and the source is words and not a link. (Task 6)
4. **A long name with a long notice:** on a laptop the map grows with the panel; on a phone nothing runs off the side. (Task 6)
5. **A site with no position, or no depth, or nothing but a name:** no empty row and no map of the wrong place at 0, 0. (Tasks 6, 7)

---

### Task 1: the trial on a real Worker

Throwaway, in the scratchpad, never committed. It answers four questions the rest stands on, before anything is built.

**Produces:** a table in the spec's *The price*, and a go or a stop.

- [x] **Step 1: Make the trial.** Take Cloudflare's React Router template, set the versions above, and write two routes over fixtures: a site's page (the fullest researched site, `tg.json` from the canvas kit) and a list of 100 rows. `entry.server.tsx` as task 5 describes it (`policyFor`). Cache on (`"cache": { "enabled": true }`), kept 20 s.
- [x] **Step 2: Deploy** as `ponor-website-trial` to its `workers.dev` address, on the free plan as the account is today.
- [x] **Step 3: Measure the computing.** 300 requests for each page, each with a different `?n=`, so that none is answered from the cache, 5 at a time; `wrangler tail --format json` gives `cpuTime` and `outcome` of each. Write down the median, the 90th percentile, the highest and the number of `exceededCpu`.
- [x] **Step 4: Check the keeping,** by `cf-cache-status`: the second request is a `HIT` and does not run the Worker; after 20 s it is not; when the route is made to answer 503, the kept page comes back (`STALE`), and with nothing kept the 503 does.
- [x] **Step 5: Check the scripts.** In headless Chrome and WebKit the page takes over (a counter button works) and the console has no complaint about the policy or about hydration.
- [x] **Step 6: Delete the Worker** (`wrangler delete --name ponor-website-trial`) and write the table into the spec.
- [x] **Step 7: Decide.** **Go:** no `exceededCpu` among the 600 and a 90th percentile of at most 10 ms for both pages. **Otherwise stop** and take the numbers to the owner. Tasks 2 to 7 hold for either host; only *Deploy* in task 8 would change.

**Result, 2026-12-24: stop.** 0 refused, but the 90th percentile is 20 ms for a site and 36 ms for a list, over the bar of 10. The table is in the spec; the choice is the owner's. Whatever they choose, `workers/app.ts` imports the server build statically, so that it loads at start-up: that alone halved the 90th percentile of a site's page.

### Task 2: what the server answers (file 16)

**Files:**
- Create: `supabase/migrations/20260902091500_website.sql`, `supabase/tests/website.sql`, `src/db/websiteRpcParity.test.ts`
- Modify: `supabase/README.md` (*Applying #181*, the list of files), `supabase/tests/run.sh`, `supabase/tests/README.md`, `supabase/tests/function_grants.sql` and `src/db/functionGrantsParity.test.ts` (five guest functions more), `DESIGN.md` §5 (the five functions)

**Produces**, all `language sql stable security invoker set search_path = ''`, revoked `from public, anon, authenticated`, granted to `anon, authenticated`:

- `website_index() returns jsonb` → `{ sites, confirmed, centres, countries: [{ country, sites, confirmed, centres }], regions: [{ id, name, sites }] }`. *Confirmed* is `research = 'verified'`. A place with no country counts in the totals only; a region with no public site is left out.
- `website_places(p_region uuid default null, p_country text default null) returns jsonb` → `{ sites: [...], centres: [...] }`, by folded name, then id. A site is an array: `[end, name, other names or 0, latitude, longitude, country, region id, kinds, min depth, max depth, research, notice]`; a centre `[end, name, latitude, longitude, country]`. Positions are rounded to 5 places. With `p_region` there are no centres.
- `website_site(p_end text) returns jsonb` → SQL null when nobody has it; `{ state: 'gone' }`; `{ state: 'merged', end, name }` of the survivor; or `{ state: 'active', site, region: { id, name } | null, details, near }`. `site` has exactly `id, name, country, latitude, longitude, salinity, water_body, entry, min_depth_m, max_depth_m, altitude_m, site_types, suitable_for, alt_names, description, wreck_name, wreck_sunk_year, research, notice, source, updated_at`. `details` is `site_details(id)`. `near` is the six nearest public sites within 50 km, `{ end, name, site_types, min_depth_m, max_depth_m, research, notice, latitude, longitude, distance_km }`.
- `website_centre(p_end text) returns jsonb` → the same states; `centre` has exactly `id, name, country, latitude, longitude, website, address, phone, email, opening_hours, services, agencies, description, source, updated_at`; `near` as above.
- `website_search(p_text text) returns jsonb` → `{ total, sites, centres }` in the arrays of `website_places`. The text is cut to 100 characters and folded by `name_fold`; a match is `position(<text> in <folded name>) > 0`, for a site also in any of `folded_names(alt_names)`. Names that begin with it come first, then sites before centres, then by name; 100 rows in all.

An end is looked for as `right(id::text, 12)`, only when `p_end` is 12 characters of `0-9a-f`; should two rows share it, the older `created_at` answers.

- [ ] **Step 1: Write the failing SQL tests**, one `\echo case:` each, as guest and as a signed-in diver, over about ten invented places:
  - an active site answers with its region, its details and `near` in order of distance, itself not among them, one 51 km away not either;
  - hidden, deleted, pending and private places are in no function's answer: `gone` for hidden and deleted, null for pending and private; also when the caller created them;
  - merged gives the survivor's end and name; merged into a hidden one is `gone`;
  - an end nobody has, one of 11 characters, one in capitals and `%` give null;
  - a site without a position answers, with `near` as `[]`;
  - `website_places` by region, by country and for everything, and the numbers of `website_index` equal the rows counted there;
  - the search: *elph* finds *Elphinstone Reef*; an other name is found; *Škola* is found by *skola*; `%` and `_` are letters and not wildcards; an empty text gives `total: 0`; 120 matches give 100 rows and `total: 120`;
  - no answer's text contains `created_by` or the creator's id.
- [ ] **Step 2: Start the throwaway Postgres** (`supabase/tests/README.md`, *Setup*) and see them fail: `supabase/tests/run.sh fresh supabase/tests/website.sql` → *function public.website_index() does not exist*.
- [ ] **Step 3: Write file 16** and see them pass → `PASS (fresh)`.
- [ ] **Step 4: Measure on real numbers:** 4,000 sites and 4,300 centres made by `generate_series`. `website_site` takes at most 50 ms and `website_places()` at most 500 ms, or an index on `right(id::text, 12)` goes into the file.
- [ ] **Step 5: Write `websiteRpcParity.test.ts`**, with `src/testing/migrationSql.ts`: each of the five is `security invoker`; each that reads `dive_sites` or `dive_centers` names `status` and `deleted_at`; the words `'verified'`, `'active'`, `'merged'` are in the app's vocabularies; the keys of `site` and `centre` are the lists above. Run `npx jest src/db`.
- [ ] **Step 6: Write *Applying #181*:** the file whole in one transaction, and one check, whose expected answer is `5, 0`:

```sql
select count(*) filter (where has_function_privilege('anon', to_regprocedure(f), 'execute')) as guest,
       count(*) filter (where (select prosecdef from pg_proc where oid = to_regprocedure(f))) as definer
  from unnest(array['public.website_index()', 'public.website_places(uuid, text)', 'public.website_site(text)',
                    'public.website_centre(text)', 'public.website_search(text)']) as f;
```

- [ ] **Step 7: Teach `run.sh` a section that pastes only new files.** Today it stops with *there is no partial paste to show*. When nothing is left out, the partial database is the base with nothing pasted, and the check must answer it otherwise (`0, 0`). `SECTION` is 181 by default. Run `fresh`, then `upgrade` → `PASS (upgrade)`; then `fresh` for every other test file.
- [ ] **Step 8: Commit:** `What the website asks the server (#181)`

### Task 3: the folder, the app's words, and nobody walking into it

**Files:**
- Create: `website/package.json`, `package-lock.json`, `tsconfig.json`, `vite.config.ts`, `react-router.config.ts`, `wrangler.jsonc`, `vitest.config.ts`, `workers/app.ts`, `app/root.tsx`, `app/routes.ts`, `app/i18n.ts`, `app/i18n.test.ts`, `app/theme.css`, `app/theme.test.ts`, `scripts/writeThemeCss.mjs`
- Modify: `tsconfig.json`, `tsconfig.test.json`, `jest.config.js`, `metro.config.js`, `eslint.config.js`

**Produces:**
- `website/app/i18n.ts`: `t`, `activeLanguage(): 'en'`, `decimalSeparator(): string`, `type TranslationKey`, over `src/i18n/en`, with the `figure` formatter as `src/i18n/index.ts` has it. A Vite plugin in `vite.config.ts` gives this module to every file under `../src` that imports `../i18n`.
- The alias `@app/*` → `../src/*`, used for `domain/*`, `format/display`, `format/units`, `theme/tokens`, `i18n/en`, `i18n/countryNames`. They import no package but through `../i18n` (checked 2026-12-24), so the build needs only the website's own.
- `app/theme.css`: the tokens as `--bg`, `--surface`, `--border`, `--fg`, `--fg-muted`, `--action`, `--action-fg`, `--map-label`, `--map-label-fg`, `--band-1` … `--band-6`, light by default and dark under `prefers-color-scheme: dark`; written by `npm run theme`.
- The commands `dev`, `build`, `test`, `typecheck`, `theme`.

`react-router.config.ts`: `ssr: true`, `routeDiscovery: { mode: 'initial' }`, which saves a request a page. `wrangler.jsonc`: name `ponor-website`, cache enabled, `nodejs_compat`, no routes. Fonts are Fontsource's Archivo and IBM Plex Mono (latin and latin-ext), served from our own address.

- [ ] **Step 1: Write the failing tests.** `i18n.test.ts`: `formatSiteRange(17, 30, 'depth', 'metric')` is `'17–30 m'`; `formatCreditLine({ kind: 'researched', at: '2026-12-01', count: 6 })` begins `'Researched 1 Dec 2026 from 6 sources.'`; `t('count.sites', { count: 1234 })` is what the app writes. `theme.test.ts`: `theme.css` is what `writeThemeCss.mjs` writes from today's tokens.
- [ ] **Step 2: See them fail**, write the files, see them pass: `cd website && npm test`.
- [ ] **Step 3: Keep the app's tools out:** `website` in both `exclude` lists; `<rootDir>/website/` in `testPathIgnorePatterns` and `modulePathIgnorePatterns`; `website/**` in ESLint's `globalIgnores`; in Metro a `blockList` entry anchored at this checkout's `website/`, added to the ones it has.
- [ ] **Step 4: Prove it** with `website/node_modules` present: `npx tsc --listFilesOnly | grep -c /website/` → 0, the same with `-p tsconfig.test.json`; `npx jest --listTests | grep -c /website/` → 0; `npm run lint` reads nothing there; `npm run web:export` gives the same `entry-<hash>` as before the change.
- [ ] **Step 5: Commit:** `A folder for the website, with the app's own words (#181)`

`npm run typecheck` in `website/` needs the root's packages too: TypeScript follows `../i18n` into the app, whatever Vite does.

### Task 4: addresses, and reading the answer

**Files:** Create `website/app/address.ts`, `catalogue.ts`, `siteAnswer.ts`, `appLinks.ts`, each with its `.test.ts`

**Produces:**
- `placeEnd(id: string): string`; `slugOf(name: string | null): string`; `sitePath(place: { end: string; name: string | null }): string`; `endFromParam(param: string): string | null`; `ORIGIN = 'https://ponor.app'`
- `askCatalogue(env: CatalogueEnv, fn: string, args: object): Promise<unknown>`, `interface CatalogueEnv { SUPABASE_URL: string; SUPABASE_ANON_KEY: string }`, `class CatalogueUnavailable extends Error`
- `type SiteAnswer = { kind: 'site'; site: PublicSite; region: { id: string; name: string } | null; details: SiteDetails | null; near: NearPlace[] } | { kind: 'merged'; end: string; name: string | null } | { kind: 'gone' } | { kind: 'none' }`; `readSiteAnswer(value: unknown): SiteAnswer`
- `appLinks.logDive(id)` `/app/dive/new?site=<id>`, `.site(id)` `/app/site/<id>`, `.home` `/app/`

- [ ] **Step 1: Write the failing tests:**
  - `slugOf`: `'SS Thistlegorm'` → `'ss-thistlegorm'`; `'Škola & Lom č. 2'` → `'skola-lom-c-2'`; `'Blåhøj'` → `'blahoj'`; `'Straße'` → `'strasse'`; `'Голубая дыра'`, `'🐠'` and null → `''`; a name of 200 letters is cut to 80.
  - `sitePath` with an empty slug is `/site/<end>`. `endFromParam` reads the end from `<slug>-<end>`, from the end alone, from a whole id and from capitals; null for 11 characters, for `ss-thistlegorm` and for `''`.
  - `endFromParam(sitePath(p).slice(6)) === p.end` for every name above.
  - `askCatalogue` posts to `/rest/v1/rpc/<fn>` with the key as `apikey` and `Authorization`, as supabase-js does; a 500, a network error, an answer that is not JSON and one that takes over 8 s throw `CatalogueUnavailable`; its message holds neither address nor key.
  - `readSiteAnswer`: each state; `details` through `parseSiteDetails`; null is `none`; a string, or an active answer without an id, throws `CatalogueUnavailable`; a `near` row without an end is skipped.
- [ ] **Step 2: See them fail, implement, see them pass.** `slugOf` starts from the app's `foldForMatching`, then writes out the letters that does not split: ø o, ł l, đ d, ð d, þ th, ß ss, æ ae, œ oe, ı i.
- [ ] **Step 3: Commit:** `A site's address, and the server's answer read (#181)`

### Task 5: what the website answers

**Files:**
- Create: `website/app/routes/site.tsx` (its loader; the page in task 6), `app/routes/unknown.tsx`, `app/entry.server.tsx`, `app/contentPolicy.ts` + test, `app/answerHeaders.ts` + test, `public/_headers`, `test/fakeCatalogue.ts`, `test/server.ts`, `test/answers.test.ts`
- Modify: `website/workers/app.ts`

**Produces:**
- `policyFor(html: string, mark: string): Promise<{ html: string; policy: string }>`: the SHA-256 fingerprints of the inline scripts that carry `nonce="<mark>"`, then every such attribute taken out.
- `answerHeaders(input: { host: string; status: number }): Record<string, string>`, set in `workers/app.ts` on every answer, `.data` ones included.
- `test/server.ts` builds the website, starts a fake Supabase and the built Worker in workerd, both on free ports, and stops both. `fakeCatalogue.ts` answers by end: a full site, a bare one, merged, gone, null, 500, and one that never answers.

The policy: `default-src 'none'; script-src 'self' <fingerprints>; style-src 'self'; img-src 'self' data: blob: https://tiles.openfreemap.org; font-src 'self'; connect-src 'self' https://tiles.openfreemap.org; worker-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'`. Supabase joins `connect-src` with the signed-in part.

| Status | `Cloudflare-CDN-Cache-Control` | `Cache-Control` |
|---|---|---|
| 200, 301, 404, 410 | `public, max-age=600, stale-if-error=86400` | `public, max-age=0` |
| 5xx | `no-store` | `no-store` |

Every answer also carries `X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin-when-cross-origin`; on any host but `ponor.app` also `X-Robots-Tag: noindex`.

- [ ] **Step 1: Write the failing tests** against the running Worker:
  - the right address → 200; another name before the end, the whole id, capitals and a slash at the end → 301 to the right one, in one step; a nameless site at `/site/<end>` → 200;
  - merged → 301 to the survivor; gone → 410; null, and a param without an end → 404, the latter without asking Supabase; `/nothing` → 404;
  - 500 from Supabase → 503 with `no-store`; no answer → 503 in under 9 s;
  - the headers of the table for each, on the page and on its `.data`;
  - **each inline script of the page has its fingerprint in the policy and no `nonce` is left;** a site whose description is `</script><script>alert(1)</script>` shows it as text, and its script is not among the fingerprints;
  - no answer holds a key, the project's address or `created_by`.
- [ ] **Step 2: See them fail, implement, see them pass:** `cd website && npm test`. The page is rendered whole before it is sent (`allReady`), since the fingerprints go in the header.
- [ ] **Step 3: Commit:** `Statuses, keeping and the policy of the website's answers (#181)`

### Task 6: a site's page

**Files:**
- Create: `website/app/sitePage.ts` + test, `app/text.ts`, `app/styles.css`, `app/components/{Header,Footer,ClosingBand,PlacePanel,NoticeCard,FactList,TextList,SourceList,NearList,SourceRefs,StatePage}.tsx`, `test/page.test.ts`
- Modify: `website/app/routes/site.tsx`, `unknown.tsx`, `root.tsx`

**Consumes:** `SiteAnswer` (task 4); from the app `markCards`, `sectionSources`, `knownSources`, `variantsFor`, `creditLines`, and the formatters of `format/display`.

**Produces:** `sitePageView(answer: Extract<SiteAnswer, { kind: 'site' }>): SitePageView`, every string of the page in order, so that the components only lay out.

Order on the page: header; the map with the panel on it (breadcrumbs, name, depth, two lines, notices, *Log a dive here*); description; *What to expect*; *Hazards*; *The site*; *History*; *Near here*; *Sources* with the credit; closing band; footer. On a phone *The site* comes right after the description.

What the view decides:
- **Depth:** `17–30 m`; with the deeper end alone *to 15 m*.
- **The panel's lines:** the kinds, the first with a capital, and *sunk 1941* (*Wreck, sunk 1941*), then *by boat*, *from shore*, or *from shore or by boat*; under it *strong current* and *for whom* (*experienced*; *Open Water* keeps its capitals). With none of these, the position.
- **Rows of *The site*,** each only when it has a value: Depth, Visibility, Water temperature, Current, Best months, Entry, Water, Salinity, Altitude, Suitable for, Sunk (Wreck, with a name), Other names, Position. *sources give …* and the sources' own wording stand under their row as in the app, and the section ends with the app's *Sources* line.
- **Prohibited:** no *Log a dive here*. **Only a position:** *We only know its name and where it is. If you have dived here, you can add what you know in the app.*
- **Title:** *SS Thistlegorm, Red Sea, Egypt: wreck dive, 17–30 m*: the first kind; *dive site* without one; what is missing is left out. **Description:** the first 155 characters of the text, cut at a word, with …; without a text *Dive site in Red Sea, Saudi Arabia, at 22.2545, 38.9527.*
- A canonical link, `og:title`, `og:description`, and `BreadcrumbList` and `Place` as structured data through React Router's `script:ld+json`.
- A source is a link only when its address parses and is `http:` or `https:`.

Copy: strip 2 for *This place is no longer here* and *The dive sites can’t be read right now*; strip 3 for the band, whose text is *A free dive log for your browser.* until the store release. The address nobody has takes the look of *This place is no longer here* with *There is nothing at this address* and *Find a dive site*.

- [ ] **Step 1: Draw that last page on the board** (phone, light and dark), and correct strip 2's note that a place with only a position *is not offered to search engines*; ask the owner to look. Its words are built only as he approves them.
- [ ] **Step 2: Write the failing tests of `sitePageView`:** the full site gives the board's lines and rows word for word; the prohibited, unconfirmed and bare ones as strip 2; a site that says nothing at all has no empty row; `updated_at` and `source` alone draw nothing; a damaged document and a `javascript:` source as in *Review focus* 3; the title and description for each.
- [ ] **Step 3: Write the failing tests of the HTML** (`page.test.ts`, the running Worker, no browser): the text, title, description and canonical link are in it; one `h1`; the sources' numbers lead to their rows; every string of `sitePageView` is there; every page under test holds the OpenStreetMap credit.
- [ ] **Step 4: Implement, see them pass.** Class names and `styles.css`; one break at 900 px. The laptop's map is a grid area the panel shares, so that the taller one gives the height, 640 px at the least.
- [ ] **Step 5: Look at it** in headless Chrome and WebKit, 1280 and 393 px, light and dark, each state, and with a name of 90 letters and a notice of 600: beside the board, nothing off the side (`scrollWidth` equals the width), the page readable with JavaScript off.
- [ ] **Step 6: Commit:** `A site's page on the website (#181)`

### Task 7: the map on it

**Files:** Create `website/app/components/SiteMap.tsx`, `app/map/drawSiteMap.ts`, `app/map/siteMapData.ts` + test, `scripts/copyMapWorker.mjs`

**Produces:** `<SiteMap site near />`; `siteMapData(site, near)`: GeoJSON with `kind: 'here' | 'confirmed' | 'other'`; `drawSiteMap(element, data, dark): Promise<() => void>`, imported only in the browser.

Until the map is there, and with JavaScript off, its place is a plain ground of the same height with the position on it. If it fails, or has not drawn within 10 s, that ground says *The map could not be loaded.* over the position. In this pull request the marks are the site and its six nearest; the whole catalogue joins with `/places.json` in the next. The styles, the worker served from our own address and the marks' look come from `src/components/DiveMap.web.tsx`; the lighter names in dark from the canvas kit's `maps.mjs`; the wheel and the fingers from MapLibre's `cooperativeGestures`.

- [ ] **Step 1: Write the failing tests:** `siteMapData` marks a confirmed place filled and others hollow, leaves out one without a position, and is null for a site without one, when no map stands on the page and the panel keeps its place; a site at 179.9° has its neighbour across the line 0.2° away and not 359.8°.
- [ ] **Step 2: Implement, see them pass.** The map code is asked for once the page has taken over.
- [ ] **Step 3: Check in Chrome and WebKit:** the page scrolls under a wheel over the map; Ctrl and the wheel zoom; the names are readable in dark; with OpenFreeMap blocked the ground says so; nothing moves when the map comes in (layout shift 0); no complaint about the policy in the console.
- [ ] **Step 4: Commit:** `The map on a site's page (#181)`

### Task 8: a preview for every pull request, and the check on the real catalogue

**Files:** Create `.github/workflows/website.yml`; Modify `DESIGN.md` §4 (the folder `website/`), `README.md`, the spec (*The price*, with the real numbers)

The workflow runs when `website/**`, `src/domain/**`, `src/format/**`, `src/i18n/**`, `src/theme/**` or itself changes, on pull requests and `main`: install both, typecheck, test, build. With the secrets there, it deploys a pull request to the Worker `ponor-website-preview` at `workers.dev`, with `SUPABASE_URL` and `SUPABASE_ANON_KEY` from the secrets the web app has. It deploys nothing from `main` until the switch. The address goes into the run's summary.

- [ ] **Step 1: Write the workflow**, and check it by a run on the branch without the token: everything but the deploy is green. *(The first push and the pull request wait for the owner's yes.)*
- [ ] **Step 2: After the owner's two steps** (the paste and the token) run it again and open the preview.
- [ ] **Step 3: Check on the real catalogue:** 40 sites drawn at random over confirmed, unconfirmed, prohibited and bare ones: each answers 200 at its address, and every public value of its row is on the page; one of today's hidden sites answers 410; a merged one, if there is any, redirects.
- [ ] **Step 4: Measure again** as in task 1, over 300 different sites: the computing, and the time to first text on the slow-phone setting of the first measurement (4× slower processor, slow 4G) → under 2 s. Write both into the spec and the PR body.
- [ ] **Step 5: Check the keeping:** a second request is a `HIT`; one after 10 minutes is not.
- [ ] **Step 6: The whole gate** of *Global constraints*, then the PR: `The website's server side and a site's page (#181)`, `Part of #181`, with the SQL runs, the numbers and pictures of each state.

## Left for the next plans

The header's links to `/map`, `/regions`, `/countries` and *What is Ponor* lead to the page for an unknown address on the preview; they get their pages before anything reaches `ponor.app`. The one line that tells a signed-in browser apart comes with the switch, since only there website and app share an address. `/privacy`, `/support` and `/about` can be built any time after task 6, once #15 has their words.

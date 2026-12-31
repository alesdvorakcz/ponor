# The public website, third part: the front page and the root of ponor.app (#181): implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `ponor.app` opens the website, the app stays at `ponor.app/app`, and a search engine is told of every dive site.

**Architecture:** one new page in `website/`, made by the Worker from two functions that are already on the server (no new SQL), and two answers for crawlers. The switch is one more route, `ponor.app/*`, with two exceptions for the app that the deploy itself puts in place first, checks after, and takes back when the app does not answer.

**Tech stack:** as built. No new package.

**Spec:** `docs/superpowers/specs/2026-12-24-public-website-design.md`, *Going live* · **Looks:** board b181, strip 4 (picks 3 C and 4 B) and strip 7 (the picture of a shared link); kit `.superpowers/kept/issue-181/canvas/`.

One pull request, `issue-181-front-page`, `Part of #181`. An independent review before its merge.

## Global constraints

- `/app` and everything under it is the app's, before, during and after. Nothing in this plan changes a file the app is built from, comments apart.
- Search engines get the same HTML as everybody. The page is whole without JavaScript.
- Kept 10 minutes by Cloudflare, 24 hours when the server fails, by browsers not at all, as every page. **An address that can carry a sign-in code is never kept.**
- Only our own scripts run. No `style=` in JSX, no `dangerouslySetInnerHTML`, no cookies. Colours are tokens.
- The website's own words only in `website/app/text.ts`; the app's words are put together in the Worker.
- Public repository: no artifact link, preview address, key or personal data. Invented dives in the pictures of the app. No attribution lines.
- Before the pull request: in the root `npm run typecheck && npm run lint && npm test -- --ci` and the script tests; in `website/` `npm run typecheck && npm test`.

## Needs the owner

| When | What |
|---|---|
| Now | His yes to this plan, and to the picture of a shared link (strip 7) |
| Before the merge | Nothing at Cloudflare: the token of 30 December already may change the routes of `ponor.app` |
| The merge | It is the switch. Two minutes later `ponor.app` is the website |
| After it, in any order, none of it urgent | At Cloudflare, that each of the website's fourteen routes *fails open* (the review: it is set for each route, not once), and *Always Use HTTPS*: over the free 100,000 requests a day visitors get the app and not an error page. `www.ponor.app` and `ponor.online` lead to `ponor.app`. Google Search Console. All but Search Console a session can do in his browser when he says so |

`www.ponor.app` has no DNS record today and answers nothing. `ponor.online` is with its registrar and shows the registrar's page, without `https`. To redirect it for free, the domain moves to the same Cloudflare account (its nameservers are changed at the registrar), so whether it has any mail has to be looked at first.

## Checked on 2026-12-31

- **A route without a Worker beats a wider one with one**, and is documented as the way round a Worker ([routes](https://developers.cloudflare.com/workers/configuration/routing/routes/)). Wrangler cannot make such a route; the API can, where `script` is optional ([create a route](https://developers.cloudflare.com/api/workers/routes/methods/create/)).
- **A pattern without a star does not match the address with a `?` after it.** So `/app?code=…` still comes to the Worker, which has to send it on.
- **The front page's data:** 2.3 ms to parse, 1 to 5 ms to read, 1 to 5 ms for the marks on a laptop: less than the file of all sites, which stands on the preview at 46 ms. The marks are 20 kB in the page, 6 kB as sent. All 3,742 sites are inside the frame.
- **The sitemap:** 3,927 addresses, 274 kB, 61 kB as sent, of 50,000 allowed in one file.
- The app's own checks ask its `*.pages.dev` address, so they do not see the switch.

## Review focus

1. **A sign-in link that lands at `/app?code=…`**, without the slash: it opens the app with the code, and no copy of the address is kept anywhere. (Task 3)
2. **An exception for `/app` is missing, or somebody gave it a Worker:** the deploy stops before the wide route is up. The app does not answer after it: the wide route is taken away again without anybody being there. (Task 4)
3. **The catalogue does not answer:** the front page says so (503) and the sitemap is a 503 too, never an empty or shorter list, which a search engine would take as *these are gone*. (Tasks 1, 3)
4. **A region whose name leaves no address, or two with one address:** on the front page a name without a link, in the sitemap once or not at all. (Tasks 1, 3)
5. **An old address:** `/mail/icon.png` in a mail from before the move, `/admin`, `/favicon.ico` asked for by a robot. Any other one is the website's own *There is nothing at this address*, with the way on. (Task 3)

---

### Task 1: the front page

**Files:**
- Create: `website/app/homePage.ts`, `website/app/routes/home.tsx`, `website/app/components/AppBand.tsx`, `website/test/home.test.ts`
- Modify: `routes.ts` (`index('routes/home.tsx')`), `searchPage.ts` (`worldOf` moves to `world/projection.ts` as `marksOf(sites): WorldMarks | null`), `components/Header.tsx` (the wordmark is a `Link` to `/`), `head.ts`, `text.ts`, `styles.css`

**Produces:**

```ts
homeView(index: CatalogueIndex, sites: readonly ListedSite[]): {
  heading: string;                          // '3,742 dive sites in 97 countries'
  about: string;                            // strip 4's sentence, with the number of confirmed sites
  world: WorldMarks | null;
  regions: ListLink[]; countries: ListLink[];   // the twelve with the most sites, equal ones by name
  allRegions: string; allCountries: string;     // 'All 84 regions', 'All 97 countries'
}
```

- `website_index` and `website_places` at once, through `answered`. Heading and sentence as on the board; the header has no search field (`search={false}`).
- The drawn world is a link to `/map` named *Open the map*; under it *Confirmed*, *Not confirmed yet* and the same link in words. A phone shows six regions and six countries, the other six are hidden by the style sheet.
- `<title>` *Ponor · A map of dive sites, a logbook for your dives*; canonical `https://ponor.app/`; `WebSite` structured data with the name *Ponor*.
- `AppBand`: the closing band's words, *Start a logbook*, *What is Ponor*, and the two pictures of task 2 in place of the three dives. On this page alone.

- [ ] **Step 1: Failing tests** in `home.test.ts`: whole without JavaScript, one `<h1>`, `canonical` and no `noindex`; the figures are the index's; the twelve largest in order, and a tie by name; a region without an address is a name without a link; every link opens without being led on; `/?utm_source=x` is the same page; 503 when the catalogue does not answer; nothing on it asks for a file that is not ours. In `Header`: the wordmark of every page leads to `/`.
- [ ] **Step 2: Run** `npm test` in `website/`. Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Look at it** beside strip 4: 320, 393, 900, 1,280 and 1,920 px, light and dark, without JavaScript, in Chrome and in WebKit. **Step 6: Commit.**

### Task 2: the pictures: two screens of the app, and a shared link

**Files:**
- Create: `website/app/pictures/app-dives.png`, `app-dive.png` (524 × 808), `share.png` (1,200 × 630)
- Modify: `head.ts`, `AppBand.tsx`; test in `home.test.ts`, `page.test.ts`

- **The app's screens are photographs of the app**, from its web export in a clean browser at 393 pt, dark, in English, with invented dives: the list and one dive, as strip 4 draws them. Each under 40 kB, `loading="lazy"`, with its size and a text for whoever does not see it.
- **`share.png`** as on strip 7: the mark, *A map of dive sites, a logbook for your dives* and the drawn world, no figures. `headTags` gives it to every page: `og:image` with the whole address, its size and text, and `twitter:card` *summary_large_image*. A site's own picture takes its place in a later pull request.

- [ ] **Step 1: Failing tests:** every kind of page names one picture, by a whole address of `ponor.app` that the build has; the band's pictures have a width, a height and a text. **Step 2: Run.** Expected: FAIL. **Step 3: Take the pictures and implement.** **Step 4: Run.** Expected: PASS. **Step 5: Commit.**

### Task 3: what a crawler and an old address get

**Files:**
- Create: `website/public/robots.txt`, `website/app/routes/sitemap[.]xml.ts`, `website/app/sitemap.ts`, `website/app/routes/toApp.ts`, `website/test/crawlers.test.ts`, `website/test/oldAddresses.test.ts`
- Modify: `routes.ts`

**Produces:** `sitemapOf(index: CatalogueIndex, sites: readonly ListedSite[]): string`

- **`robots.txt`:** everybody may read everything but `/app/`, and where the sitemap is. **`/sitemap.xml`:** `/`, `/map`, `/regions`, `/countries`, the five pages of words, every region, every country, every public site; each address once, with `ORIGIN` before it. No date: the server does not hand one out, and a wrong one is worse than none. Kept as a page is.
- **To the app, with 302 and everything after the `?` kept:** `/app` → `/app/`, and this one `no-store`; `/mail/*` → `/app/mail/*`; `/admin` and what is under it → `/app/admin…`; `/favicon.ico` → `/app/favicon.ico`.

- [ ] **Step 1: Failing tests:** the sitemap has exactly the fake catalogue's public places, no hidden or merged one, no address twice, none that is led on or `noindex`; 503 and no list when either function fails; a `<` or `&` cannot come into it. `/app?code=a%2Bb&x=1` → `/app/?code=a%2Bb&x=1` with `Cloudflare-CDN-Cache-Control: no-store`; the other three; `/dives` is a 404 page. **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS. **Step 5: Commit.**

### Task 4: the switch

**Files:**
- Create: `website/scripts/keepApp.mjs` with `keepApp.test.ts`
- Modify: `website/wrangler.jsonc`, `website/scripts/checkPublished.mjs` and its test, `website/test/ponorApp.test.ts`, `.github/workflows/website.yml`; the comments of `public/_redirects` and `public/robots.txt`

**Produces:**

```ts
keepApp({ ask, back }: { ask: Ask; back?: boolean }): Promise<string[]>   // what it did, one line each; throws with what is wrong
```

- `wrangler.jsonc` gets `"ponor.app/*"` **last**, and keeps the thirteen before it: taking the root back is then one line and one route, and the pages stay.
- **`keepApp.mjs`** finds the zone by its name and reads its routes. It makes `ponor.app/app` and `ponor.app/app/*` without a Worker where they are missing, and stops when one of them has a Worker. With `--back` it takes `ponor.app/*` away. It prints patterns, never an id or the token.
- **The workflow, on `main` alone:** `keepApp.mjs` → Publish → a step of its own that asks for the app (`/app/` and `/app/settings` with the app's own headers, its script; `/app` and `/app?x=1` lead there) → when that step fails, `keepApp.mjs --back` → the check of the pages. A pull request runs none of it and still may not hold an address of `ponor.app`.
- `checkPublished.mjs`: `/` is the website's front page; an address nobody has is the website's 404; `robots.txt` names the sitemap; the sitemap has as many sites as `/places.json`; `/mail/icon.png` arrives at the picture.

- [ ] **Step 1: Failing tests:** `keepApp` on a made-up API: nothing there, both there, one there, one with a Worker, a refused token, a second run that does nothing, `--back` with and without the route; the workflow file has the five steps in that order and `if:` on `main`; `ponorApp.test.ts`: `/`, `/nobody`, `/robots.txt`, `/sitemap.xml`, `/admin` are the website's, `/app`, `/app/`, `/app/map` are not. `checkPublished`: each new fault is told. **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS. **Step 5: Commit.**

### Task 5: write it down, review, pull request

- [ ] **Step 1:** DESIGN.md §4 (the website's part), §9 (who answers what on `ponor.app`, the way back), §10 (the decision: the front page, the exceptions made by the deploy, the sitemap without dates, `robots.txt`); the spec's *Going live* as it was done; the README where it says what is at `ponor.app`.
- [ ] **Step 2:** All checks. A fresh reviewer on the whole branch, with the list above. Its findings fixed, each with a test that failed first.
- [ ] **Step 3:** Push, pull request with pictures. On its preview, over the real catalogue: the figures, the links, computing (`cpukinds.mjs`), the first text on a slow phone, the sitemap's addresses on a sample of 40.
- [ ] **Step 4, after the merge:** the front page, the app (sign-in page, a new dive, without a network), an old mail's picture, one address of each kind on `ponor.app`. The board's strip 4 to page H as built. Then the owner's list, step by step.

**The way back**, should it be wanted later, as the review corrected it: the route `ponor.app/*` is taken away at Cloudflare, then `wrangler.jsonc` follows in a pull request (DESIGN.md §9). The root then leads to the app again, and every page of the website stays at its own address.

## Left for later, on purpose

A site's own picture for shared links; dive centres; what a signed-in diver sees (*Your logbook*, no band, their own dives): each has a board first. The banner of the iPhone app after the store release.

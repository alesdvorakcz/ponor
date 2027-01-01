# The public website at ponor.app (#181) — design

Issue #181. On 2026-12-24 the owner decided that `ponor.app` becomes a website of its own for reading about
dive sites, beside the web app, which moves to `ponor.app/app` (#229); and he picked its look on the canvas
board `b181`: a site's page begins with the map (1 B), and Ponor is mentioned in a band at the end (2 A). The
issue's *Decisions* hold the picks and the calls drawn on the board. This document says how it is built, and is
what a builder plans from. Where it and the board disagree, the board wins on looks and this document on
everything else. A call of its own is marked *my call*, and the owner may still correct it. **The owner approved
it on 2026-12-24**, and asked to avoid the $5 a month if it can be done; *The price* and *Freshness* were
changed for that afterwards.

## Intent

A place's page in the app is empty for 4 to 6 seconds in a new browser (11 to 21 on a slow phone) and has
nothing in it for a search engine, because the app first downloads a database. Someone who looks up a dive site
should read about it at once, without an account, and learn on the way that Ponor exists.

**Where it is going** (the owner, 2026-12-24): first of all a website, with functions similar to the app's: a
catalogue of sites and dive centres and something of a social network for divers, in one. It works online only;
the app is the one that works without a network. This document builds the first part of that and chooses what
the rest can stand on (*What it grows into*).

## Goals

- A page for every public site, dive centre, region and country, a map of all of them, a search, a home page,
  and a sitemap.
- **The whole catalogue, sites and centres, can be indexed exactly as somebody without an account sees it** (the
  owner's condition, 2026-12-24). A search engine gets the same HTML as everybody, with nothing added for it and
  nothing that appears only once a script has run.
- **Text first.** A site's whole text is in the HTML the server sends. With JavaScript off only the maps, the
  suggestions while typing and what is the diver's own are missing.
- **A place the admin hides or merges is gone from every page, list, map and the sitemap within 10 minutes**,
  with nobody doing anything (*Freshness*).
- **For a signed-in diver the website is their own** (the owner's wish, 2026-12-24): on a site's page they see
  their dives there, and in lists and on maps which places they have dived (*Signed in*).
- **One origin, one sign-in**: the website never puts the app's session or logbook at risk (*Security*).
- Free to run at the start, and no more than a small fixed sum a month after (*Costs*).

## Non-goals

In the first version: logging and changing dives (they open the app until then), reviews and profiles (#43), all
of them parts of *What it grows into*; a second sign-in form; Czech; a units switch (metric only, as the texts
are); a theme switch (it follows the browser); editing or suggesting anything (*Suggest a correction* opens the
app); visitor analytics, which would bring somebody else's script; photos. **Never:** working without a network.

**What would make it a failure even if it works:** a second copy of a rule the app already owns (§4.1), the
logbook's above all; showing something a guest may not read; a choice made now that has to be undone for
what the website grows into.

## Constraints

- The board's look, §0.1 and §0.2: ink for every depth range, controls monochrome, dark and light by the
  browser's setting, Archivo and IBM Plex Mono from our own address.
- The repository is public: no project address or key in it.
- The owner pastes the SQL; the code must say something sensible before he has.
- #229 is live first. The app's files, headers and offline copy under `/app/` are its own.

## Approaches

### What makes the pages

| | What it is | For | Against |
|---|---|---|---|
| **A. React Router on a Cloudflare Worker — recommended** | One React application: the server sends finished pages, the browser then takes them over | Made for what the website grows into: forms, saving and showing the result, pages that differ by who is signed in. One set of components for everything. Moving between pages keeps the map and does not load anew. React is what the app is written in | Its code goes to every reader, after the text (about 100 KB compressed; to be measured). It needs more computing for a page than plain templates |
| B. Astro on a Worker | Templates turned into plain HTML; React only in marked parts of a page | The lightest for someone who only reads, and the cheapest to run | Every part that answers to the diver is an island of its own. With a logbook, reviews and profiles that is most of the website, and a site's row, the search and the header would be needed on both sides |
| C. Files made in advance | Every page built after each change | The fastest and simplest to host | A hidden place stays until the next build, and nothing on it can be a diver's own |

An earlier draft of this document recommended Astro, for a website that is only read. The owner's wider aim turned
it round. The app's own screens cannot be reused either way: they are React Native.

**The price, and how it is kept at nothing.** React's rendering of the longest list (473 rows) took 15 ms on a
first run and 0.6 ms after that (Node on a laptop). Cloudflare's free plan allows 10 ms of computing a request,
forgives a Worker that goes over it now and then, and stops one that does so all the time; its documentation
gives 10 to 20 ms as usual for pages made on the server. So:

1. **A finished page is kept, not only its data** (*Freshness*). A page is computed once in 10 minutes, however many
   people read it. A search engine that walks through thousands of pages still has each computed, so the next two
   matter as well.
2. A list is split into pages of 100 rows, each with an address of its own (*my call*).
3. **The first step of the plan measures** a site's page and a list on a real Worker on the free plan.

**Measured on 2026-12-24**, on a temporary Worker on the owner's free plan, deleted afterwards. No request was
answered from the cache in these runs. Computing in ms, as Cloudflare reports it for about 60 % of the requests:

| Run | Page | Requests | Median | 90 % within | Highest | Refused |
|---|---|---|---|---|---|---|
| React Router's template as it comes | a site / a list of 100 | 300 / 300 | 6 / 14 | 40 / 51 | 155 / 137 | 0 |
| The website loaded at start-up, not in the first request | a site / a list of 100 | 300 / 300 | 5 / 16 | 20 / 36 | 54 / 110 | 0 |
| The same, 39 requests a second for 39 s | a list of 100 | 1,500 | 10 | 28 | 179 | 0 |
| The same, a request every 2.6 s | a site / a list of 100 | 10 / 10 | 7 / 11 | 13 / 21 | 13 / 21 | 0 |

- **It does not fit the limit on paper** (90 % within 10 ms was the bar), a list less than a site's page. The
  expensive requests are the first ones of each freshly started copy of the Worker.
- **Nothing was refused**: all 2,720 requests were answered. Cloudflare does not promise that it stays so.
- **Keeping works on the free plan:** a second request is a `HIT` and does not run the Worker, pages, their data and
  404 alike; after its time a page is made anew; with the server down the kept page comes back (`STALE`); a 503 is
  not kept. The scripts' fingerprints pass in Chrome and in WebKit, on a kept page too, with no complaint.

**Measured again on 2026-12-29**, on the first pull request's preview: the finished site's page, over the real
catalogue, each time another site and none answered from the cache.

| Run | Requests | Median | 90 % within | Highest | Refused |
|---|---|---|---|---|---|
| 300 sites, five at once | 300 | 10 | 20 | 66 | 0 |
| 20 sites, one every 3 s, as a search engine walks | 20 | 7 | 14 | 18 | 0 |
| The redirects from an old name, in both runs | 320 | 1 | 3 | 20 | 0 |

- **The real page costs what the trial's did**: about four in ten pages go over 10 ms, and nothing was refused. The
  bar on paper is still not met, and Cloudflare still promises nothing above it.
- An answer that has to be made takes 0.12 s in the middle and 0.18 s for 90 % of the pages. The second request is
  a `HIT`, a 404's too.
- **On a slow phone** (a processor four times slower, 1.6 Mb/s, 150 ms) the first text stands after 0.5 to 0.8 s and
  the map after 6 to 7 s. The bar was 2 s; the browser app takes 11 to 21 s to show the same words.

**Measured again on 2026-12-31**, on the second part's preview, over the real catalogue: 24 requests of each kind,
four at once, none answered from the cache. Nothing was refused.

| Page | Median | 90 % within | Highest | The whole answer, median |
|---|---|---|---|---|
| all the regions / all the countries | 13 / 11 | 46 / 34 | 58 / 45 | 0.25 s |
| a region / a country, the twenty largest | 24 / 17 | 74 / 45 | 82 / 56 | 0.34 s |
| a search | 10 | 52 | 62 | 0.8 s |
| the map page | 5 | 22 | 38 | 0.12 s |
| the file of all sites | 46 | 87 | 108 | 1.4 s |

- **The lists cost more than a site's page, and the file of all sites the most**, four to five times what the plan
  allows on paper. It is made once in ten minutes at most in each of Cloudflare's places, and without it only the
  map page and the names offered while typing are missing: every list and the search itself stand without it.
- **On a slow phone** the first text stands after 0.6 to 2 s, the bar, with the page computed for that visit.
- All pull requests share one preview, so the one that was put up last is what stands there.
- **The front page and the sitemap**, on the third part's preview the same day, 16 requests of each: 36 and 24 ms in the
  middle, 102 and 63 at most, nothing refused; an answer that has to be made takes 1.2 and 1 s, most of it the list of
  all sites on its way from the database. On the slow phone the front page's first text stands after 1.5 to 1.7 s.

If it still does not fit, there are two ways, chosen with the numbers in hand: the $5 plan, or **another host
for the same code**, since React Router is not tied to Cloudflare. Compared on 2026-12-24: Vercel's free plan
counts computing by the month (4 hours) rather than by the request, stops when they are used up, and is for
personal or non-commercial use only; it would also have to pass `/app` on to Cloudflare, or carry the app too.
Netlify's free plan counts every request and gigabyte against 300 credits a month. Render's free servers fall
asleep after 15 minutes and take about a minute to wake, which a visitor from a search would not wait for.

### Where the pages read from

| | For | Against |
|---|---|---|
| **A. Five small read-only functions on Supabase, pages kept 10 minutes by Cloudflare — recommended** | One question per page; the server already knows the distances, the survivors of merges and who may read what | One more SQL file to paste |
| B. Only what a guest can read today | No SQL | Nothing finds a site by the end of its id and nothing lists a region, so the website would download the whole catalogue (five calls, 3.2 s) again and again, keep it in memory and work each page out itself |
| C. A copy of the catalogue at Cloudflare, refreshed by a timer | Survives Supabase sleeping | A second catalogue to keep right |

### How the website and the app share one address

| | For | Against |
|---|---|---|
| **A. The website is a Worker on `ponor.app/*`; `/app` is left to the app's Pages project — recommended** | Two deployments that cannot break each other | Cloudflare's documentation says a route wins over a custom domain, but names Workers and R2, not Pages. So the plan proves it first (*Going live*) |
| B. One Worker holds the website and the app's files | No question about routes | Every release of one is a release of both. **It is what we do if A does not hold** |

## The pages

| Address | What | Offered to search engines |
|---|---|---|
| `/` | Home: the figures, search, the map, regions and countries with the most sites | yes |
| `/site/<name>-<end>` | A site; `<end>` is the last 12 characters of its id | yes |
| `/centre/<name>-<end>` | A dive centre, addressed the same way | yes |
| `/region/<name>`, `/country/<name>` | Its sites by name, beside a map; a country's centres too. `?page=2` is the next hundred, `?kind=wreck` narrows them | yes, without `?kind` |
| `/regions`, `/countries` | All of them, with how many sites | yes |
| `/map` | Every place, and a list that follows the map | yes |
| `/search?q=` | Regions and countries by that name, then sites and centres | no |
| `/about`, `/support`, `/privacy`; `/cs/support`, `/cs/privacy` | *What is Ponor*, *Contact*, *Privacy*, the last two in Czech too; the words are #15's, approved 2026-12-30 | yes |
| `/sitemap.xml`, `/robots.txt` | Home, the map, the text pages, regions, countries, every public site and centre | |

- **Only the end of a site's address finds it.** Any other name before it, or the whole id as `/site/<id>`,
  answers with a permanent redirect to the right address, so a renamed place keeps its links. No two of today's
  3,812 rows share an end; should two ever, the older one answers (*my call*).
- A name in an address is the place's name in lower case, without accents, with hyphens; when nothing is left,
  the end stands alone. Country names are the app's English ones (`countryNames.ts`).
- A region is found by its name alone. The database does not keep the names apart, so should two come to share an
  address, the younger one carries the end of its id too. A renamed region's old address is a 404 (*my call*).
- **A merged place** redirects to the one that stayed. **A hidden or deleted one** answers 410 with the board's
  *This place is no longer here*. **An address nobody has** answers 404 with a page of its own.
- *Offered to search engines* means in the sitemap, without `noindex`, and reached by ordinary links from the lists.
  **Every public site and centre is offered**, also a place known by its position alone and a prohibited one. This
  replaces the issue's call that only confirmed sites are. What a search engine then does with pages that say
  little is its own decision; should they weigh on the rest, leaving them out of the sitemap is one condition.
- Search results and narrowed lists carry `noindex`: they repeat what other pages say.
- `robots.txt` lets everyone read the website and nobody `/app/` (*my call*). The zone's own choices about AI
  crawlers still stand above it, as today.
- Each page has its own title and description, in the form on the board's strip 7, and a canonical address. A
  site also carries its breadcrumbs and position as structured data.

**A site's page shows what the app's site page shows**, research included: description, facts, what to expect,
hazards, history, conditions, notices, sources with their numbers, and the OpenStreetMap credit. This ends #91's
rule that nobody can collect the whole research layer; §10 records it. Rows without a value are left out.
*Near here* is the six nearest places within 50 km (*my call*).

**A centre's page shows what the app's shows to somebody without an account:** name, country, position on a map,
description, services, agencies, address, opening hours, website, phone and email, those that are there. 4,289
centres are public, all with a position, half with a website, few with a description. A centre has no region, so
it is listed under its country and near a site (*my call*); a region's page leaves centres to its map.

**The three text pages wait for nothing but their words**, and the website does not wait for them. The store
listing needs `/privacy` and `/support` before the release, so they carry the only deadline here. They are built
in `website/`, in place of the plain files in the app's `public/` agreed on #15 on 2026-12-10, when the app was
still to stay at the root. They can go live on routes of their own before the switch (*Going live*). If the
switch comes first, a link to a page that has no words yet is left out (*my call*).

**All of these are drawn and picked** (2026-12-31 and 2027-01-01): the front page with the drawn world and two
real screens of the app (3 C, 4 B), the regions by part of the world (5 B), the search with the drawn world beside it
(6 B). A centre's page is a site's page with other facts (10 A), and a country's centres have a page beside its sites
(11 A). Somebody signed in has a line in a site's panel, with the dives further down (12 A), and the number of their
dives beside every place they have dived at (13 A). The text pages take the look of a site's text and are not drawn,
as the issue's *Decisions* say.

## What the server answers

A new migration, file 16, with five functions. Each runs as the caller (`security invoker`), is granted to
`anon` and `authenticated` after the usual revoke by name (#60), names every key it returns, and never returns
who created a place.

| Function | Returns |
|---|---|
| `website_index()` | How many sites, confirmed sites and centres, in all and per country (code); sites per region (id, name) |
| `website_places(p_region, p_country)` | The compact list of sites and of centres, for one region, one country, or everything: end of id, name, other names, position, country, region, kinds, depths, research, notice |
| `website_site(p_end)` | One site: its row without the review columns, its region, `site_details`' document, the six nearest; or where it was merged to; or that it is gone; or null |
| `website_centre(p_end)` | One centre, in the same way: its row without the review columns, the six nearest sites; or where it was merged to; or that it is gone; or null |
| `website_search(p_text)` | The sites and centres whose name or other name contains the text, in the compact list's form: names that begin with it first, 100 at most, and how many there are in all |

- **The trap:** a guest may read hidden and merged rows (70 hidden ones today), because a phone has to be told
  about them, and `site_details` answers for them too. So each function keeps to `status = 'active'` and
  `deleted_at is null` itself, and a test holds each to it.
- `website_site` and `website_centre` take a merge one step, as `merge_place` allows no chains. A survivor that
  is not public is *gone*.
- **The results page finds everything the suggestions showed.** Both look for the text inside a name, accents
  aside, and among a site's other names, as the app's own list does; a site found by another name says which.
  `search_sites` alone would not do: it compares whole names, so *reef* or *elph* does not find *Elphinstone
  Reef*, and it takes about 1 s (measured). It is asked only when nothing contains the text, for a near
  spelling, before the page says *Nothing by that name* (*my call*). Regions and countries are matched by the
  Worker, from `website_index()`.
- `supabase/README.md` gets *Applying #181*. It adds functions and changes nothing that exists, so it can be
  pasted any time before the website goes live. The SQL is proven on the throwaway Postgres, and a parity test
  holds the names of the kinds, notices and research words to the app's.

## Freshness

- **Cloudflare keeps each finished page for 10 minutes**, in the cache in front of the Worker; so it does the data React
  Router asks for when moving between pages, and `/places.json`. It can, because the page is the same for everybody
  and the diver's own part is added in the browser. Browsers keep pages for none. Every deploy starts with nothing
  kept. A page that one day is somebody's own is never kept.
- After 10 minutes the next visitor waits for a fresh page. Giving the old one meanwhile is switched off, since a
  rarely read page would then show a hidden place long after.
- **When Supabase does not answer** within 8 s, or answers with an error, a page kept from the last 24 hours is
  shown again; without one the page says *The dive sites can't be read right now* (503, never kept).
- What is out of our hands: a search engine's own copy, until it comes back and meets the 410.

## In the browser

The page is whole before any of this, and stays whole without it: links are links, and the search is a plain form.
Each part is loaded after the text, and only where it is used:

1. **React Router and the page's own code**, which takes the page over: from then on moving to another page asks only
   for its data.
2. **The session's one line**, before the first paint: whether this browser holds a Ponor session. It looks for
   the key's name and never reads the value. If there is one, the button at the top says *Your logbook* and the
   closing band is hidden. An expired session still says *Your logbook*. It is renewed where the dives are asked for;
   when the server refuses, the next page says *Sign in*.
3. **Suggestions**, loaded when the search field is used: places, regions and countries, folded and matched by
   the app's own `foldForMatching`. Enter goes to `/search` with or without them.
4. **The map**: MapLibre with OpenFreeMap's two styles, as in the app (442 KB compressed), and `/places.json`,
   the compact list (about 145 KB compressed for sites; centres are a second file, asked for where they are
   shown). Until it is there, the map's place is a plain ground of the same height with the position on it, so
   nothing jumps; if it never comes, that stays, with the board's words. Marks are drawn on the map's own layer,
   not as 3,742 elements. The page scrolls under a wheel or one finger; two fingers, or Ctrl or ⌘ and the wheel,
   zoom.

## Signed in

**The server sends the same page to everybody.** The diver's part is added in their browser, which reads their dives
from Supabase with the app's own session. So no diver's dive ever passes through the website's server or into a
kept page, and Supabase's own rule, a diver reads only their own rows, is what guards
them (`dives_select_own`). Nothing new is needed in the SQL.

- **On a site's page: *Your dives here***, each dive with its number, date, depth and time, newest first. A row
  opens the dive in the app, `/app/dive/<id>`; *Log a dive here* stays as it is. A single dive's depth takes its
  colour, as §0.1 allows. Someone signed in who has not dived there sees no empty list.
- **In lists, in search and on the maps** the places they have dived stand out, by ink and weight and not by
  colour, as in the app (*my call*; the owner asked for the list on a site's page).
- **Signing in** happens in the app, which has the only form: *Sign in* on the website opens it with the page to
  come back to, and the app returns there. It takes only a path of our own address, so a link made up by somebody
  else cannot send a diver elsewhere. This small change in the app is part of this step (*my call*). Signing out
  is the app's too; the website then forgets the diver at once, in every tab.
- **One session, two readers.** The website uses the sign-in half of the same library with the same key
  in the browser's store, so an expired session is renewed as between two tabs of the app. It loads only for
  someone who has a session, and only where a page shows their dives (25 KB compressed).
- **Rules from the app, again:** which dives belong to a site (`domain/siteDives`: by its id, else by the folded
  name) and a dive's number (`domain/diveNumber`, over the whole logbook and the count of dives before Ponor,
  since numbers are computed). So the browser reads the few columns those need for all of the diver's dives,
  however many answers that takes, and keeps them nowhere. A dive whose site was merged and has not been moved
  by the app yet counts at the survivor.
- **What it cannot show:** a dive the phone has not sent yet, and the diver's own version of a place (#55); the
  page shows what everybody sees. When the dives cannot be read, the page says so in their place, and the rest
  stays.

## What it grows into

The website is several projects, and this issue is the first. Each of the others gets an issue and a board of its
own, and its order is the owner's to change (*the order is my call*):

1. **This issue:** the catalogue, sites and dive centres, regions, countries, search, a map, and a diver's own dives
   at a site.
2. **The logbook:** the list of dives, a dive's page, the form, stats. Online only.
3. **People:** a diver's public profile and reviews of sites and centres (#43). A username is there since #147, and
   reporting and hiding since #57 for places.
4. **The social part:** following divers, what is new, comments. It starts with rules for who sees what.

**Nothing a diver has logged becomes public by itself**, in any of these: a review is a text of its own, which #43
already says.

What is decided now so that these are additions and not rebuilds:

- **The website writes as one more device of the diver's:** through `push_changes`, as the app sends its dives, and
  with ids made the same way. The phone gets such a dive at its next sync, and nothing new is needed on the server.
- **The logbook's rules stay the app's:** what a valid dive is, what carries over from the last one and what is
  computed (`domain/diveFormSchema`, `carryOver`, `derived`) bundle without React Native (tried). The form's look is
  the website's own.
- **Addresses** under `/logbook` and `/diver` are kept free, and links into the app are made in one place.
- **Before other people's texts are shown** (step 3), how the session is kept in the browser is looked at again. It
  lies where any script on this address could read it, which is safe only as long as no script but ours can run.

The issue says the website never grows a second logbook. That line goes: what must not grow is a second set of the
logbook's rules. **The browser app stays at `/app`.** It is the one that works without a network. Whether it is still
needed once the logbook is on the website is decided then.

## Security

- **Only our own scripts run**, by a Content-Security-Policy: scripts, workers and connections to this address, plus
  OpenFreeMap for the map's tiles and Supabase for a signed-in diver's own dives. Everything public is read by the
  Worker. React Router writes a few lines of script into each page. **They are allowed by their fingerprints** (hashes
  in the policy), because a kept page cannot carry a one-time mark. The server gives React Router a random mark for
  each rendering and takes fingerprints only of scripts that carry it, so a script smuggled in through a text would
  still not run.
- The headers for `/app/*` stay the app's own (`public/_headers`); the website needs no cross-origin isolation.
- Every text from the catalogue is escaped (React does it, and nothing goes round it), and a source is a link
  only when its address is `http` or `https`.
- No cookies and no visitor tracking, so no banner.

## Into the app

| On the website | Opens |
|---|---|
| *Open the app*, *Your logbook*, *Start a logbook* | `/app/` |
| *Log a dive here* | `/app/dive/new?site=<id>` (#157) |
| *Suggest a correction*, *add what you know in the app* | `/app/site/<id>` |
| *Sign in* | the app's sign-in, and back |
| a dive under *Your dives here* | `/app/dive/<id>` |

**A gap in the app, for an issue of its own.** Someone who has never opened the app in this browser has no
places in it yet. Today a site's page then says *Site not found.* until the download is done, and #157's form
opens without the place and says nothing. Both should wait for the one place the address names. The website can
go live without it, but its main button then disappoints exactly the new visitor, so it should come first.

**On an iPhone**, a link inside one domain stays in Safari. After the store release each page gets Safari's own
app banner with the page's address in it; the app reading that address belongs to that later step.

## The code

- **A folder `website/`** in this repository with its own `package.json`, so the app's installs and builds do not
  change. The app's tools must not walk into it: Metro, Jest, both TypeScript programs and the lint.
- **Rules come from the app, not copied:** `domain/siteDetails`, `sitePage`, `regions`, `geo`, `search`, `words`,
  `theme/tokens`, `i18n/countryNames`, and the English words of `i18n/en` wherever both say the same thing. They
  bundle without React Native (tried).
- **`format/display` does not, contrary to what the issue says:** it reaches React Native and Expo through
  `src/i18n/index`. The website's build puts its own small module in that one's place, with the same `t`,
  `activeLanguage` and `decimalSeparator`, always English. Tried too: the app's own lines come out.
- The website's own sentences live in one file.
- **A workflow of its own**: on a pull request, tests, build and a preview at a `workers.dev` address, which
  tells search engines to stay away; on `main`, the release. It runs when the shared modules change too,
  so a change in the app that breaks the website is red in that pull request.
- **Tests:** addresses and redirects; each state of a site's page; escaping; that every script in a page is
  allowed by the policy sent with it and a smuggled one is not, and no page holds a creator's id; the SQL. Then
  a look in headless Chrome and WebKit, dark and light, phone and laptop, with JavaScript off, and with the
  map's server unreachable.

## Costs

| | Free up to | What we would use |
|---|---|---|
| Cloudflare Workers | 100,000 requests a day, kept answers included; 10 ms of computing each | A visitor's first page is roughly 10 to 15 requests and each next one fewer, so some 7,000 to 10,000 pages a day. Whether 10 ms is enough is measured first. Over it Cloudflare sends visitors to what lies behind the Worker, the app. The paid plan is $5 a month |
| Supabase | 5 GB sent a month | 2 to 6 KB for a site's page that is not kept; the compact list about 0.6 GB a month if it is asked for all day |
| OpenFreeMap | no limit | as the app |

A visit to any page also keeps the free Supabase project from falling asleep (#11).

## Going live

1. #229 is live, and the owner has pasted the SQL.
2. Proof: one address is routed to the Worker, and `/app/` still opens. It is `/privacy` if its words are
   ready, else one that means nothing, such as `/website-check`. If Pages wins over the route, we take approach B
   of *How they share one address*. After it, each text page can have its own route as soon as it has its words.
   *2026-12-30: all three are ready, so all of them are the proof, in both languages, with `/assets/*` for their
   files. The header and the foot lead only to pages that are there; the map, the lists and the search of board
   b181 come back with those pages, from `website/app/components/Header.tsx` as it was in `2cc2367b`.*
3. The switch: `ponor.app/*` goes to the Worker, `ponor.app/app` and `ponor.app/app/*` to none. `/app?…` still
   reaches the Worker, which redirects it to `/app/?…` with everything after the `?` kept, because sign-in links
   carry their code there.
   The app's own files stay as #229 leaves them, the `index.html` at the top included: it is what opens
   `/app/settings` and every other address of the app. The Worker answers `/` before it. In approach B the
   website's front page needs another name and a rule of its own for `/`.
4. What #229 leaves outside `/app` is listed on that day, and whatever a mail or a browser still asks for keeps
   answering: `/mail/*`, the picture and the fonts of mails sent before #229, and `/admin`, the link in the morning
   mails of that time, both lead to the same address under `/app`. A browser that opened the app at `/` before #229 keeps its old offline worker over the whole
   address, and could show the old app when the website fails. Those browsers are the owner's own; clearing the
   site's data once is enough (#229), and nothing is built for it.
   *As built (2026-12-31): the deploy itself makes the two routes without a Worker, before the wide one goes up
   (`website/scripts/keepApp.mjs`), asks for the app after, and takes the wide one back if the website answers for
   it. `/favicon.ico` leads to the app's too. Nothing of what is sent on is kept.*
5. `www.ponor.app` and `ponor.online` redirect to `ponor.app`.
6. The sitemap goes to Google Search Console.

**Going back** is taking the route `ponor.app/*` away at Cloudflare, which acts at once: the app's project then answers
`/` with the way to `/app/` again. `website/wrangler.jsonc` follows in a pull request, before the website is deployed
again, since a deploy puts back what the file still names (DESIGN.md §9).

**In pull requests**, as #76 did it; only the last closes #181: (1) the SQL and a site's page with all its
states, on a preview address, with the computing measured; (2) the other pages and the switch, which became three on
2026-12-31: first the app waits for the place a link names, then every page but the front one stands on `ponor.app` at
its own address, then the front page, the sitemap and the switch, small enough to be read whole; (3) dive centres; (4) what a signed-in diver sees, and the way to sign in and back;
(5) the pictures for shared links. The SQL for all of them comes with the first, so it is pasted once.
DESIGN.md's §4 and §5 are brought up to date with it. The text pages are a small one of their own, any time
after the first. The fourth can only be tried for real once website and app share the address, so it follows the
switch; before that it runs against a local server that serves both. Until the fifth, a shared link shows its
title, its description and one picture for the whole website. The pictures have to be drawn by a real browser,
1,939 for the confirmed sites alone, so they are made by a script after each catalogue import; other places keep
the common picture, and where the drawn ones are kept is settled then.

## What needs the owner

- A choice between $5 a month and another host, only if the measuring says that the free plan is not enough.
- Approval of this document, and of the boards still to be drawn.
- Pasting *Applying #181*.
- A second Cloudflare token, the repository secret `CLOUDFLARE_WORKERS_TOKEN`: for the preview it may edit Workers
  scripts, for going live the zone's Workers routes too. The one there is may edit Pages only, and stays so.
- The redirects of `www.ponor.app` and `ponor.online`, and Search Console.
- The words of the three text pages (#15); a session can draft them. The website is not in v1's milestone, but the
  first pull request is what puts `/privacy` and `/support` at `ponor.app`, so it is worth doing before the release.

## Done when

- A site's page has its text, title and description in the HTML, reads with JavaScript off, and shows its first
  text within 2 s on the slow-phone setting where the app took 11 to 21 s.
- Every public site and centre is in the sitemap, its address answers without JavaScript with everything somebody
  without an account sees in the browser, and a check compares the two on a sample.
- A place hidden for a test is gone from its page, its lists, the map and the sitemap within 10 minutes.
- Every place the suggestions show for a text is on its results page too.
- Signed in in the app, a diver sees on a site's page the same dives, with the same numbers, as on the app's page of
  that site; signed out, or signed in as someone else, none of them.
- The app at `/app/` opens, signs in and works without a network as it did before the switch.
- The sitemap is submitted, and Google reports pages as indexed.
- DESIGN.md records it, #26's *no web-only browse view* and #91's rule included; the board moves to its page.

## Left to the builder

File layout inside `website/`; the exact cache headers; whether `website_site` needs an index (measure on the
real number of rows); how the folder is kept out of each tool; the names of the Worker and of its settings; how
the map's names are kept from covering each other; which test runner the folder uses.

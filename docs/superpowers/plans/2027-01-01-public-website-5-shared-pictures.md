# The public website, fifth part: a site's own picture for a shared link (#181): implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** a link to a dive site, sent in a message, shows that site: its name, depth, kind and where in the world it is.

**Architecture:** every picture is drawn before the website is put up, by a script of the deploy, and goes up as a file. The Worker draws nothing. The script asks the built website itself for `/places.json`, where every word is ready, and draws each site over Natural Earth's land and borders. An address of a picture that is not there leads to the website's own.

**Looks:** board b181, strip 16, pick 14 B; kit `.superpowers/kept/issue-181/canvas/share/site/`.

One pull request, `issue-181-shared-pictures`, `Part of #181`. An independent review of every commit before its merge.

## Checked on 2027-01-01

- Workers' free plan takes [20,000 files in a version](https://developers.cloudflare.com/workers/platform/limits/), 25 MiB each; there are 4,148 public sites. A request for a file does not run the Worker. Wrangler sends only files that are not there yet, and the same site gives the same file.
- One picture takes 32 ms to draw and 17 ms to make small (64 colours): some 24 kB. All of them take about four minutes on one core and 100 MB.
- WhatsApp asks for [less than 600 kB](https://developers.facebook.com/documentation/business-messaging/whatsapp/link-previews/), and many report 300 kB as the limit that holds.
- 15 public sites have a name in letters that Archivo does not have.

## Calls made here

| What | Call |
|---|---|
| Which pages | Every public site. Regions, countries, dive centres and the rest keep the website's picture |
| What is on it | What a row of a list says: the name, the depth, the kind, the region and the country, and *unconfirmed* or *diving prohibited* |
| When | With every deploy of `main`, and once a week by itself, for what was added or corrected since. A pull request draws one in forty, for its preview |
| The catalogue does not answer, or gives much less than it should | The deploy stops, and what is up stays up with its pictures |
| A place taken down | Its page says so at once; its picture stays at its own address until the next deploy |

## Tasks

- [ ] **1. One picture.** `website/scripts/pictures/land.mjs` (the land around a place), `words.mjs` (a name that fits), `picture.mjs` (`pictureOf(place): string | null`, an SVG). Tests: the country's own land is told from the others'; a place at the 180th meridian has land on both sides; in the open sea the map goes out until there is some; a name of 153 letters keeps to its panel; letters nobody can draw give null; text is escaped; lakes are water, and Crimea and the north of Cyprus are one piece with their countries.
- [ ] **2. All of them.** `website/scripts/drawPictures.mjs`: reads `/places.json`, draws on every core, writes `build/client/pictures/<end>.png`. Tests over the fake catalogue: the files are there, 1200 × 630, under 300 kB, the same twice; a catalogue that does not answer, or has too few sites, stops it.
- [ ] **3. The page and the address.** `og:image` and its words on a site's page; `/pictures/…` without a file leads to the website's picture; `_headers`; the route in `wrangler.jsonc`.
- [ ] **4. The deploy.** `website.yml`: the pictures before *Publish*, and `workflow_dispatch`, which publishes `main` alone. `website-weekly.yml` starts it once a week: GitHub turns a workflow with a schedule off after sixty idle days.
- [ ] **5. Beside it.** A page opened in the middle of a deploy: a module script that does not come loads the page anew once, after a moment. An icon for an iPhone's home screen.
- [ ] **6.** DESIGN.md §4, §9, §10; the preview; the independent review; the pull request.

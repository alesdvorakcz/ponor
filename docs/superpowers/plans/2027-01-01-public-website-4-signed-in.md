# The public website, fourth part: what a signed-in diver sees (#181): implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a diver who is signed in at `ponor.app` finds their own dives on a site's page and the count of them wherever that site is listed or drawn, and can sign in from the website and come back to the page they were on.

**Architecture:** the server sends everybody the same page. One line of script in its head looks, before the first paint, whether this browser holds the app's session, and only then the browser brings a second script, which reads the diver's dives from Supabase as the app would and keeps them in memory. The sign-in form stays in the app, which learns to go back to a page of the website.

**Tech stack:** as built, and `@supabase/auth-js`, the sign-in half of the library the app has, at the app's version (25 kB compressed; the whole library is 59 kB). No new SQL.

**Spec:** `docs/superpowers/specs/2026-12-24-public-website-design.md`, *Signed in* · **Looks:** board b181, strips 13 (pick 12 A), 14 (pick 13 A) and 15; kit `.superpowers/kept/issue-181/canvas/signed-in/`.

One pull request, `issue-181-signed-in`, `Part of #181`. An independent review of every commit before its merge.

## Global constraints

- **No diver's dive passes through the website's server or into a kept page.** The Worker never sees a session.
- A page without JavaScript, and for somebody not signed in, is what it was, plus *Sign in*.
- Nothing moves under a reader when the dives come: the panel keeps the line's room while they are read.
- Only our own scripts run; `connect-src` gets the one address of Supabase. No `style=` in JSX, no cookies. Colours are tokens, and a depth takes its colour only when it is one dive's (§0.1).
- The app's formatters stay out of the browser: they bring its every word. What the website writes itself is held to them by a test.
- The app returns only to a path of our own address outside `/app`.
- Public repository: no address of the project, key, artifact link or real dive. No attribution lines.
- Before the pull request: in the root `npm run typecheck && npm run lint && npm test -- --ci` and the script tests; in `website/` `npm run typecheck && npm test`.

## Calls made here

| What | Call |
|---|---|
| A sign-in that brought dives of this browser into the account, or removed another account's logbook | The app stays, on Dives, where it says so (#152). Leaving at once would lose the sentence, and the dives would not be sent yet |
| One that had nothing to say | Back to the page |
| Somebody already signed in who comes to the form with a page to go back to | Back to the page at once |
| The app's page of a dive, in a browser that has not downloaded the logbook yet | *Downloading your logbook…* where it said *Dive not found.*, as a site's page does since pick 7 A |
| A dive named by hand, without a site of the catalogue | Counts at every site of that name, on maps too: the rule of the app's own lists |
| The address and the public key | From the Worker's settings through the root route, not baked into the build |
| How long the dives are kept | In memory, until the page is left. Read again when a browser brings the page back, and dropped the moment the session goes |

## Review focus

1. **Signed out in another tab, or another account signed in:** the first diver's dives are gone from the page at once, and an answer that is still on its way is not shown. (Task 3)
2. **A made-up link `/app/account?from=…`** with `//elsewhere`, `https://…`, `javascript:`, a backslash, or the app's own account page: it leads nowhere but the app. (Task 1)
3. **More than a thousand dives:** all are read, and the numbers are right. (Task 3)
4. **A dive whose site was merged** counts at the survivor, over two merges too, and a dive at a hidden site nowhere. (Task 3)
5. **An expired session without a network:** the page says the dives could not be loaded, and the session stays for the app. (Task 3)

---

### Task 1: the app goes back to the website after a sign-in

**Files:** create `src/platform/websitePage.ts`, `src/platform/websitePage.web.ts`, `src/platform/websitePage.web.test.ts`; modify `src/screens/AccountScreen.tsx`, `src/navigation/leaveScreen.ts`, `src/cloud/catalogueDownload.ts`, `src/screens/DiveDetailScreen.tsx`, `src/i18n/en.ts`, `src/i18n/cs.ts` and their tests.

**Produces:** `pageOfWebsite(from: unknown): string | null` (null on a phone; in a browser the path, query and hash of an address of this origin outside `webBase()`, else null) · `openWebsitePage(path: string): void` (`location.replace`) · `useLogbookDownload(): CatalogueDownload`.

- [ ] Tests of `pageOfWebsite`: `/site/ss-thistlegorm-42d4ef96207f`, `/map#8.35/27.6/34.05` and `/search?q=blue` come back as they are; `//x.test/a`, `/\\x.test`, `https://x.test/`, `javascript:alert(1)`, `/app`, `/app/account?from=/map`, `/site/../app/account`, `''`, `undefined` and an array give null; with no base path, null.
- [ ] Tests of the account page with `from`: a sign-in that has nothing to say opens the page and goes nowhere in the app; one that adopted dives goes to `/` and leaves the notice; a session already there opens the page; a new password still owed does not; *‹ Back* opens the page; without `from` all is as it was.
- [ ] Tests of the dive's page: no dive, signed in and no download ended: the sentence of the download, or of its failure; ended: *Dive not found.*
- [ ] Code, tests green, commit.

### Task 2: the website knows that somebody is signed in

**Files:** create `website/app/session.ts` (+ test), `website/app/nonce.ts`, `website/app/components/SignIn.tsx`; modify `root.tsx`, `entry.server.tsx`, `contentPolicy.ts` (+ test), `appLinks.ts` (+ test), `components/Header.tsx`, `ClosingBand.tsx`, `AppBand.tsx`, `text.ts`, `styles.css`, `test/page.test.ts`.

**Produces:** `sessionKey(url: string): string` (`sb-<first part of the host>-auth-token`, the library's own) · `sessionCheck(key: string): string`, the script · class `signed-in` on `<html>` · `appLinks.signIn(from: string)`, `appLinks.dive(id: string)` · root loader `{ supabase: { url, key } }` · `policyFor(html, mark, connect: string)`.

- [ ] Tests: the key is the one `@supabase/supabase-js` would use; the script sets the class with the key there, not without it, and does nothing when the store throws; the page carries it before its styles are used, its fingerprint is in the policy, and the policy names Supabase's address; *Sign in* leads to `/app/account?from=` with the page's own path; both bands ask *Already have a logbook?*
- [ ] Code: both words of the button are in the page and the class picks one; the bands are hidden by the class. *Sign in* takes the address as it stands at the press, the map's place in it included. Commit.

### Task 3: the diver's dives, read in the browser

**Files:** create `website/app/diver/readDives.ts`, `website/app/diver/diver.ts`, `website/app/diver/diveWords.ts`, `website/app/diver/useDiver.ts` and tests, `website/test/fakeDiver.ts`.

**Produces:** `interface MyDive { id; path; number; date; about; depth: string | null; band: 1–6 | null }` · `interface Diver { at(place: { path: string; name: string }): number; divesAt(place): MyDive[] }` · `readDives(supabase, signal): Promise<Diver | null>` (null: the session is over) · `useDiver(): { state: 'none' | 'reading' | 'failed' | 'here'; diver: Diver | null }`.

- [ ] Tests over a fake Supabase: the question asks for the diver's own rows by `user_id`, not deleted, a thousand at a time until all are there; `dives_before` shifts the numbers; order and numbers are the app's (`compareDiveOrder`, `assignDiveNumbers`); merges by `resolveMergeTargets`; an expired session is renewed first; a refused renewal gives null; no network throws and leaves the store alone; the words equal `formatDiveDate`, `formatDepth`, `formatDuration` and the band `depthBand`.
- [ ] Tests of `useDiver`: nothing is asked without the key; read once for a visit; gone at once when the key goes; another account's dives are read anew; an answer after a sign-out is dropped; a page the browser brought back is asked again.
- [ ] Code, commit.

### Task 4: your dives on a site's page (pick 12 A)

**Files:** create `website/app/components/YourDives.tsx` (+ test), `DivedHere.tsx`; modify `PlacePanel.tsx`, `routes/site.tsx`, `text.ts`, `styles.css`.

- [ ] Tests: *You dived here 3 times, last on 12 May 2026* (once, twice) leads to the section; five rows, then *All 12 dives here* shows the rest and the focus stays; a row opens the dive in the app; nobody who has not dived there sees either; *Your dives could not be loaded.*; the line's room is kept while they are read.
- [ ] Code, commit.

### Task 5: the count wherever a site stands (pick 13 A)

**Files:** create `website/app/components/DiveCount.tsx`; modify `PlaceList.tsx`, `SearchField.tsx`, `PlaceCard.tsx`, `PlacesMap.tsx`, `WorldMap.tsx`, `SiteMap.tsx`, `map/drawPlacesMap.client.ts`, `map/drawSiteMap.client.ts`, `styles.css` and tests.

- [ ] Tests: the count stands after a site's name in a list, in what the search offers and on a map's card, read out as *you dived here 3 times*; not at a dive centre, a region or a country; the map is given the counts when they come and again after it is drawn anew; the mark answers to a press.
- [ ] Code: the app's pill, 21 px, ink with the ground's text, over the dot. Commit.

### Task 6: small things, and the words about it

- [ ] The search says *1 region, 29 dive sites and 16 dive centres*. The sentence about centres that did not come stands in the head of the list and moves nothing.
- [ ] *Privacy* in both languages: what this website reads when somebody is signed in, and the day it changed.
- [ ] `DESIGN.md` §4, §9, §10 and the spec where the build differs. Commit.

### Task 7: seen working

- [ ] The built website over a fake Supabase with a diver: both widths, both schemes, a site, the map, a country, the search; signing out in another tab; the app's own build beside it on one address for the way there and back.
- [ ] The preview; the independent review; its fixes, reviewed too; the pull request.

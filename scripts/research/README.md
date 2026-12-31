# Dive-site and dive-centre research (#92, #235)

Tools that research Ponor's dive sites on the web one by one, every fact with its source, and
write each site up in our own words into the structure #91 built. A saved Claude Code workflow,
`research-sites`, runs a batch; the scripts here do everything that must not depend on a model:
reading pages, picking sites, checking that each quote is on the page it cites, and filing the
result. The design is `DESIGN.md` §10 (*the research runner*); the rules the agents follow are in
[`brief.md`](brief.md).

A second workflow, `research-centres`, reads the dive centres' own websites with the same reader and
the same quote check, and keeps the dive sites they name until each has a position: see
[*Dive centres*](#dive-centres-235) below.

The results hold short quotes from other people's pages, so they live in a separate **private**
repository, `ponor-research`, never in this one. Nothing here holds page text: the tests use
hand-written fixtures.

## Set-up, once

1. Clone `ponor-research` next to the main checkout of this repo, as a sibling folder named
   `ponor-research`. The scripts find it there from any worktree; `--repo DIR` or the
   `PONOR_RESEARCH_DIR` environment variable points them elsewhere.
2. In it, add a `.gitignore` holding `work/` and `.cache/` (drafts in flight and the page cache),
   and a `regions.json` holding `[]`. Commit both.
3. Build the queue from this checkout:

   ```bash
   node scripts/research/queue.mjs                       # asks Overpass, 2–3 minutes
   node scripts/research/queue.mjs --input saved.json    # or reads a saved Overpass response
   ```

   It writes `queue.jsonl` in tier order: sites with a Wikipedia or Wikidata link, well-tagged dive
   spots, the rest, then named charted wrecks with no diving tag. Running it again later keeps
   finished work and adds new OSM places to their tier.
4. The import's env file, `~/.config/ponor/catalogue.env` (see
   [the catalogue's README](../catalogue/README.md)), lets a batch read the sites the admin marked
   *Research first*. Without it a batch goes by the list read last, if there is one, and says so.

## Running a batch

In a Claude Code session in this repo, ask Claude to run the **`research-sites` workflow**. It takes
`{ count, repo, model }`, all optional:

- `count` — how many sites, 4 by default and 20 at most: the agents of one run share 200 web searches,
  and a site may use 10. A larger number runs as 20, and the summary says so. A pick that comes back
  with more sites than that is cut to the first of them; the others stay claimed for 6 hours, and the
  summary says how many. A batch of N sites starts 1 + 2N agents, and each site costs roughly 7
  searches (little-known ones all 10), 10 page reads and 4–5 minutes on the subscription.
- `model` — a model for the research agents only (the writers and the session keep theirs).
- `repo` — the research repo, when it is not the sibling folder.

Batches run in a session the owner watches, under that session's permission mode, and ask before
what that mode does not allow; this repo changes no permission settings. Unattended runs would want
a local allow rule such as `Write(<repo>/work/**)`, with every other write left to ask, in a local
settings file (`.claude/settings.local.json`), never in the committed one.

Several batches may run at once: each site a batch takes is claimed for 6 hours. Start each from a
message of its own, as batches started by one message may share its 200 searches. A batch stopped by
a usage limit loses only the sites in flight, and the next batch after the claims run out resumes
them — at the writing step when a checked draft is waiting.

The workflow returns a table — per site its verdict, how many facts were found and published, how
many pages were unreadable, and any failure — and how many finished sites wait to be committed.

## Sites marked *Research first*

The admin area's *Research first* puts a site before the whole queue (#148). Every batch starts by
reading the open marks from the app's database, the oldest first, and takes those sites before tier 1.
It reads one list (id, name, position, and the OpenStreetMap element if there is one) and writes
nothing there.

- A place that came from OpenStreetMap keeps its key, so its tags are read and a new result replaces
  the old one. A place a diver added is keyed by its id in the app (`site:…`) and has a name and a pin,
  and no tags. Its result is `sites/site_<id>.json`.
- The list is kept in `work/marked.jsonl` and written anew by each batch, so *Unmark* takes a site out,
  though not from under a batch already at work on it, which has the site's entry in its claim. When the
  database cannot be read, the last list stands and the batch goes on.
- **The mark closes when the import loads the result**, not when the research is finished: until then
  the site waits and no batch takes it again. A mark on a site whose result is loaded already asks for
  new research.
- Failures from before the mark do not count: marking a site gives it two new tries.
- A site with no name or no position cannot be researched and is only counted.
- **The result of a diver's place holds its name and pin**, and is committed to the private repository like
  any other. When the admin erases such a place in the app, its file stays there, and in the repository's
  history, until the owner deletes it.

The summary says all of this in one line, `marked`: *Marked Research first: 4 (1 waits for the import,
1 failed twice and is skipped, 1 has no name or no position).*

## Committing

The workflow commits nothing. When you are done for the session:

```bash
node scripts/research/commit.mjs
```

It commits everything new or changed in `sites/`, `state/`, `queue.jsonl` and `regions.json`, and in the
centres' files (`centres/`, `finds/`, `places/`, `centre-queue.jsonl`), in one commit (*Research: 23
sites (tier 1: 20, tier 2: 3), 20 centres, 3 places linked*) and pushes. Until then the results exist only
on this machine. When the push fails the commit stays; run it again and it pushes what waits. To
research a finished site again, delete its file in `sites/`; the next commit records the removal.

## Failures

A site whose agent gives up gets a line in `state/failures.jsonl` (`{ key, at, reason }`). After two
failures a batch skips it. To let batches try it again, delete its lines, or mark the site *Research
first* in the admin area.

A refused web search is not a site's failure either. The researcher stops, `release.mjs` puts the
site back in the queue at once with its draft, and nothing is logged; the summary says *back in the
queue*. A draft with no search at all does not pass the check.

A machine that cannot run the scripts is not a site's failure. When a package is missing (a pull
added a dependency and `npm install` has not run since), the batch stops at its pick with *The
research scripts cannot start* and claims nothing, and `fail.mjs` logs nothing. The message names
the script that failed to load and its error. Run `npm install` and start the batch again; if it
still fails, fix that script. A script that crashes on one site's draft is that site's failure (`script crashed: …`), so a
draft that trips a bug is skipped after two tries; delete its lines once the bug is fixed.

## Regions

A region is a large area divers know by name: a sea, an island group, a lake district. It does not
depend on a country and may span several, and it never carries a country's own name. A site has one
region or none, and it gets the one its position lies in. Research only corrects that: it names another
region of the list, or proposes a new one. To see the proposals across all results, with how many sites
each covers:

```bash
node scripts/research/regions.mjs
```

Curate them into `regions.json`. The admin area (#56) does not edit regions, so this file is the master copy of the
region list, and the catalogue import loads it. An entry:

```json
{
  "id": "019ad000-0000-7000-8000-000000000001",
  "name": "Lake Constance",
  "countries": ["AT", "CH", "DE"],
  "areas": [{ "circle": [47.6, 9.3, 38], "countries": ["AT", "CH", "DE"] }]
}
```

- `id`: a UUIDv7 in lower case (the import refuses any other spelling; macOS `uuidgen` prints upper case,
  so lower it). It never changes, so a region can be renamed.
- `name` in English; `countries`: the two-letter codes of every country the region spans.
- `areas`: where its sites lie, as `{ "box": [south, west, north, east] }` or
  `{ "circle": [latitude, longitude, kilometres] }`. An area's own `countries` keep it to sites of those
  countries (`null` for sites with none), which is how a coast is told from the lakes behind it. No box
  crosses the 180th meridian: use two.
- **Where areas overlap, the first region in the file wins**, so a smaller region goes before the larger
  one around it.

A result keeps the proposal it was given. Once the list covers its site, set the result's `region` to
`{ "id": null, "proposal": null }`, so the proposal leaves the list above. Leave its review note in the
file. The import reads a result's notes again only when the site is researched anew, so taking one out
changes nothing on the server, where the note stays until the admin closes it.

## What to look at before an import

```bash
node scripts/research/review.mjs                          # everything
node scripts/research/review.mjs --only position,renamed  # some reasons
```

It reads every result in `sites/` and lists the places a person should look at (#109). It decides
nothing and changes no result. Run it before a catalogue import, or after some batches, to settle a
group of places at once. The output quotes other people's pages, so keep it out of this repo; redirect
it to a file to read it, as the whole list is thousands of lines. `--only` prints the blocks of the
reasons you name, in that order.

Where a decision goes depends on what is wrong. Something research says: edit the result, or research
the place anew. A wrong pin: OpenStreetMap, the admin, or the owner's answer (`disputed.mjs`,
`scripts/catalogue/README.md`), as the import never takes a position from research by itself. Two places that are one: the admin merges them. A `fixme`: OpenStreetMap.

First come the counts, a line per reason, and the unclear places counted by 1° of latitude and
longitude, as few results have a region and a cluster is often one mapper's private names. Then one
block per place, with every reason it is listed for:

| Reason | What it lists |
|---|---|
| `prohibited`, `sensitive` | the notice with its sentence and quotes; bans come sorted by verdict, side by side. A place that shows a ban shows no other notice, so a grave published beside one is listed as `sensitive` too |
| `position` | a position note, the farthest first, and a pin whose decimals may be minutes (52.2051 for 52° 20.51'), as a source or a review note has a position where that puts it |
| `name`, `identity`, `conflict` | review notes of that kind. The first `identity` note of a result is the researcher's account of the place, not a doubt: it is printed as `account` |
| `disputed` | published facts that say both that it is a dive site and that it is not |
| `no`, `unclear`, `empty` | the verdict with what stands behind it; a result with no published fact |
| `renamed` | research's name where it differs from the one the catalogue would show (#118, #120), with the old name, the reason and the quote. A published name that a doubt about the place holds back is no rename, but its block shows it |
| `duplicate` | places that may be one: the same Wikipedia or Wikidata tag, or near-equal names within 200 m (1 km when one is an area, whose position is its middle) |
| `same-name` | places farther apart than that, up to 25 km, that show the same name |
| `one-publisher` | one publisher alone says whether it is a dive site (OpenStreetMap is not counted) |
| `osm-note` | OpenStreetMap's own `fixme` and `note` tags |

The distance of a position note is read out of its sentences: one so far "of the pin" first, then the
longest in a sentence about the pin, then the longest of all. It sorts the notes and measures nothing.
A review note may itself read the pin's decimals as minutes, which proves nothing. So the `pin:` line
gives the distance of every position within 1 km of the converted pin. Any of them may be that same
sum, 0 m away or more when the note rounds it: read the note.

Names are compared without case, accents, a leading article and a part after a comma, with every other
name OpenStreetMap or research gives. A number is the same in digits and as a Roman numeral up to XV
(*Exit 8* and *Exit VIII*), a side of the compass as a word in English, German, French, Spanish and
Italian (*Nord* and *North*). Other ways to write them are words like any other: *N*, *NW*, *Noord*,
*eight*. Two numbers or two sides keep two places apart (*Exit 8* and *Exit 9*), and so does a number
only one of them has (*Reef* and *Reef 2*). A side only one of them has does not, as *Reef North* may
be a part of *Reef*.

## Dive centres (#235)

A dive centre's own website says how to reach it, what it offers and which sites it dives. One reading
serves all three. A script checks every quote as it does for a site, but there is no writing step, as
nothing here is prose. The rules the agent follows are in [`centre-brief.md`](centre-brief.md).

### The order of work

1. **Build the queue**, once and after each new answer from OpenStreetMap:

   ```bash
   node scripts/research/centre-queue.mjs                       # asks Overpass, 2–3 minutes
   node scripts/research/centre-queue.mjs --input saved.json    # or reads a saved Overpass response
   ```

   It writes `centre-queue.jsonl`: centres with a website of their own first, then those with another
   contact or an address, then those with a name alone. A page on a social network, a directory or a
   closed domain is no website of its own (`social` in [`domains.json`](domains.json) lists the networks).
2. **Run batches** of the `research-centres` workflow, as for the sites. `{ count, repo, model, find }`,
   all optional: `count` is 10 by default and 20 at most. A centre takes one agent, at most 3 searches
   (none when its website opens) and 8 pages. The table names what to look at.
3. **Commit** (`commit.mjs`, as above).
4. **Collect** the sites the centres name: `node scripts/research/places.mjs collect`.
5. **Match** them with sites that have a position: `node scripts/research/places.mjs match`.
6. **Answer** what the match could not decide, then commit again.

Before the centres go anywhere, read `node scripts/research/centre-review.mjs`. What only the owner can say, whether
a centre belongs in the catalogue and whether a website is its own, is asked with
`scripts/catalogue/centre-questions.mjs`; the import takes the rest (`scripts/catalogue/README.md`, *Dive centres*).

### What a result says

`centres/<file>.json` is one centre, and a centre is done when its file exists: delete the file to
research it again. [`centre-schema.json`](centre-schema.json) has the shape.

- **`facts`**: name, website, phone, e-mail, address, opening hours, services, agencies and a few plain
  facts, each with its quote. A fact is published only when its quote is on the centre's **own** website
  and gives the value. That website is the one we hold, where its address leads, or one whose quote names
  the centre; a page on a social network is none, and on a host many customers share only the centre's part
  counts. For a centre with a name many have (*Dive Center*) a phone, an e-mail or a street address we hold
  has to stand there too. A directory publishes nothing here. A phone number has to be a number of its own on
  the page, digit for digit; only the code of the centre's own country may be added, in place of the 0. One
  the page writes with a slash or a spaced dash inside, or runs together with another, is not published, and
  neither is any part of it. A contact the researcher marked as a person's own is not kept at all.
- **What rests on the researcher**: the script finds the quote of every fact, but it cannot tell whether the
  quote speaks of the service (but for nitrox and trimix, which are looked for by name), of an agency that is
  `other`, or of what `about` says. There the quote stands beside the value for a person to compare.
- **`website_proof`**: how we know the website: we `held` it, one of our `contact`s stands on it, or only the
  `name` speaks for it. Null when nothing does.
- **`differs`**: where the pages say otherwise than OpenStreetMap. Nothing is replaced: both sides stand,
  for a person to look at.
- **`signs`**: something dated the page shows, a page that says the centre closed, a website that does
  not answer. **Nothing says that a centre is open**, as no page can show it.
- **`sites`**: the dive sites it names, each with its quote, depth, type and where it lies. A depth is kept
  when it has its unit and stands with its site, in one quote or in the site's part of the page. Printed
  coordinates are read the same way, and have to lie within 50 km of the centre and not be its own.

What a draft gave and the check did not publish is in the `unpublished` of its output, with the reason. With
`--dry` it says so and files nothing.

`centre-review.mjs` lists the centres a person should look at, and takes `--only` as `review.mjs` does:

| Reason | What it lists |
|---|---|
| `closed`, `dead-website` | a page says that it closed; the website does not answer or is not its own any more |
| `not-diving`, `not-found` | it has nothing to do with diving; no page about this very centre was found |
| `unproven-website` | a centre that was found while nothing says that the website is its own: nothing of it is published |
| `name-only-website` | the search found the website and only the name speaks for it, which may be another centre's |
| `differs` | both sides of each field, with the quote behind theirs; the count says how many of each field |
| `one-website` | centres that share a website, with the distance between them |
| `note` | the researcher left a note |

A failure is kept in `state/centre-failures.jsonl` and works as a site's does. `page.mjs`, `fail.mjs` and
`release.mjs` serve both: with `--centre` they mean the centre of that key. OpenStreetMap can turn a site
into a centre between two queues, so the two share no claim, draft or failure.

### Centres we lack

```
research-centres { find: "CZ" }
```

One agent looks for the centres of one country, with at most 18 searches and 30 pages, and files
`finds/CZ.json`: each new centre with the quote of its own page that names it, and the leads nobody could
confirm. A centre we hold already, by its website or by its name in its town, is dropped, and stands in the
file's `already_held` with the centre it was taken for: a chain's branch dropped by the chain's home page may
still be one we lack. Two kinds are kept and say which centre to compare them with: one with the name of a
centre whose town we do not know (`same_name_as`), and one with another page of a held centre's website
(`shares_website_with`). Another run for the same country adds to the file.

### Sites without a position

Hardly any centre prints coordinates, so the sites it names wait in `places/<id>.json`, one file a site,
under an id that never changes: every spelling and who uses it, who names it with which quote, depth and
type, and the `area` it must lie in, which is 50 km around each centre that names it. `not` holds the sites
somebody refused, each with its key, name and position.

```bash
node scripts/research/places.mjs collect
node scripts/research/places.mjs match                                  # against the site queue
node scripts/research/places.mjs match --against results                # against the finished sites
node scripts/research/places.mjs match --against catalogue.json         # against any other list
node scripts/research/places.mjs answer '<id>' '<key>' yes              # or no
```

- **`collect`** takes every published site without coordinates and not on a trip abroad. A site joins an
  open place of the same name when its centre lies within 50 km of every centre that names it already. It
  never joins a place that is linked or that somebody said `no` about, as nobody judged that for this
  centre, nor by a name many places share: then it starts a place of its own. Running it again changes
  nothing. What a centre's website says no longer stays in the place, and a centre whose pin was put right
  takes its 50 km along.
- **`match`** links a place by itself only when one site within reach of every centre has the same
  name, no other site of that name lies near any of them, few places share that name, no other place
  wants that site, and nobody, nor research, refused a site within a kilometre of it. Whatever `--against`
  names, it compares with every site of the queue, the results and the list, put together by key with all
  the names each has for it. A site whose research says that it is no dive site is left out, unless diving
  there is banned. The rest it lists with the reason, the distances, both sides' depth and type, and the
  command that answers. The names many places share (*Aquarium*, *The Wall*, *Lighthouse*) are a list in
  [`names.mjs`](names.mjs), and always wait for an answer.
- **`match` also looks at the links there are.** One it made itself is opened again when research then says
  that the site is none, or when OpenStreetMap has it no more. One a person made is listed and stays.
- **`answer`** is about the site, whatever key a list has it under, and is kept for good: `yes` links
  the place, `no` says it is another one, and also takes a wrong link off. `match` neither asks about
  it again nor undoes it.
- **Another list** is JSON, or a JSON object a line, of `{ key, name, alt_names?, lat, lon }`, with
  `max_depth_m` and `types` if it has them. Its keys look like `catalogue:blue_hole`. Give `answer` the
  same `--against`, or it looks the key up in the queue and the results.
- **A linked place leads the research of its site.** When a batch picks that site, its researcher gets
  the names, the pages that name it and where they say it lies, as pages to read first and never as facts.
  A site that has a result already is not researched again for it.

Names are compared as `review.mjs` compares them, so *2 Mile* and *9 Mile*, *Aquarium I* and *II*, or
*North Wall* and *South Wall* are never one place.

## Domain lists

[`domains.json`](domains.json) holds domain names only (a domain covers its subdomains):

- `directory` — dive-site directories and booking listings. A value that only one of them gives is
  not published, and their text facts never are. A listed domain is a directory whatever kind the
  researcher wrote, so add one when a result shows a directory labelled as something else.
- `social` — social networks and other places where a page is not a website of a centre's own. The centres'
  queue, their check and the search for centres we lack read it, so it decides the tier of a centre, what is
  published and what counts as a find (#235).
- `shared` — hosts where each customer has a subdomain or a folder of its own, so two pages of one host are
  two websites: a domain (`jimdofree.com`), one of any ending (`blogspot.*`), or either with the folders that
  name the customer (`sites.google.com/*/*`). It holds only what the public suffix list lacks, which the
  package `tldts` brings (`wixsite.com`, `asso.fr`, `in.th`). The centres' scripts and the reader's `--links`
  read it (#235).
- `blocked` — never read and never a source (`dive-links.com`, which OSM's bulk import copied).
- `closed` — websites that refused every page for a reason of the whole site, each with the reasons
  it gave (`robots`, `bot-protection`, `robots-unavailable`, `no-text`). The brief names them so the
  researcher passes over them, and the reader answers `UNREADABLE: closed-domain` without a request.
  Unlike `blocked`, a rule, this is a fact about today (#133). The brief lists the same domains, and
  a test keeps the two equal, so change both together.

To see whether the closed list is still right:

```bash
node scripts/research/closed.mjs              # candidates, and one fresh read per closed domain
node scripts/research/closed.mjs --no-probe   # candidates only, no network
```

It reads every result in `sites/`. A **candidate** is a host with at least 20 answers with one of
those four reasons, on at least 10 sites, and no fact whose quote was found on its pages or a
subdomain's; a missing page or a timeout is not counted either way. Listed hosts come after the new
ones. Each **closed domain** is read once again from a page a researcher wanted, past the list (the
blocked list still holds) and in a cache of its own: *OPEN* means take it off the list, *unsure*
means that page said nothing (a missing page, a timeout). Change the list by hand, in a PR.

## The files

| File | What it does |
|---|---|
| `page.mjs` | the page reader the researcher must use: robots.txt, refusals, HTML and PDF to text, a 30-day cache, `--part`, `--find`, and `--links` for a page's links to its own website (#235); with `--site <key>` it appends each page it cannot read, and why, to `work/<file>.reads.jsonl` (#129) |
| `queue.mjs` | builds `queue.jsonl` from Overpass and `scripts/osm/classify.mjs`, in tier order |
| `next.mjs` | picks and claims the next sites for a batch, each with the stage it resumes at; claims nothing when the agents' scripts cannot start |
| `marked.mjs` | reads the sites the admin marked *Research first* from the app's database into `work/marked.jsonl`; `next.mjs` runs it (#148) |
| `preflight.mjs` | loads the scripts the agents run, so a checkout missing a package (`npm install` not run after a pull) stops the batch before it claims a site |
| `check.mjs` | checks a draft's quotes on their pages, applies the publishing rules, derives values and the verdict; a `name` fact must give its `reason`, may not be a translation of a right name, and keeps the part an entry names after its last comma (#129) |
| `finish.mjs` | validates the writer's texts (caps, sources, copy guard, schema) and writes `sites/<file>.json`, with the site's unreadable pages in `effort.unreadable` (one per URL); removes the work files, the reads log included |
| `fail.mjs` | records a site's failure and frees its claim; records nothing when the agents' scripts cannot start, as that is the machine's failure |
| `release.mjs` | hands a site whose web search was refused back to the queue, with no failure logged |
| `commit.mjs` | commits and pushes the waiting results in `ponor-research` |
| `regions.mjs` | lists the region proposals across all results; `--at` says which region a position lies in |
| `positions.mjs` | reads the positions a text gives, however they are written; the check holds a quoted position to it |
| `review.mjs` | lists the places a person should look at before an import, each with its reasons (#109) |
| `centre-queue.mjs`, `centre-next.mjs` | build `centre-queue.jsonl`; pick and claim the next centres of a batch (#235) |
| `centre-check.mjs` | checks a centre's draft against its own pages, sets it beside what we hold and files `centres/<file>.json`; `--dry` files nothing |
| `centre-find.mjs` | the centres of a country that we hold (`known`), and the check of those an agent found (`check`), into `finds/<CC>.json` |
| `centre-review.mjs` | lists the centres a person should look at |
| `other-places.jsonl`, `answers.jsonl` | in the research repo: where the sites OpenStreetMap lacks came from, and what the owner decided. The import's (`scripts/catalogue/README.md`) |
| `places.mjs` | keeps the sites somebody names and nobody places, and links them once another source has a position |
| `leads.mjs` | reads the places, and what a linked one tells the research of its site |
| `closed.mjs` | prints the domains that look closed and reads each closed domain once again, to keep `closed` in `domains.json` current (#133) |
| `brief.md` | the rules both agents follow, and the shapes of the draft and the texts |
| `centre-brief.md` | the rules of the centres' agent, and the shapes of its drafts |
| `schema.json`, `centre-schema.json` | the JSON Schema of a site's result and of a centre's |
| `domains.json` | the directory, social, shared, blocked and closed domains |
| `paths.mjs`, `state.mjs` | where the research repo and its files are; claims, drafts, failures, finished results, each for the sites and for the centres |
| `text.mjs`, `robots.mjs`, `pdf.mjs`, `domains.mjs`, `values.mjs`, `centre-values.mjs` | the reader's and the checks' parts |
| `names.mjs`, `print.mjs` | when two names may be one place's, and which many places share; how the lists are printed |

The sites' workflow is `.claude/workflows/research-sites.js`, and its two agents are
`.claude/agents/site-researcher.md` (web search and the reader, no WebFetch) and
`.claude/agents/site-writer.md` (no web). The centres' is `.claude/workflows/research-centres.js`, with
`.claude/agents/centre-researcher.md` for both of its jobs.

## Tests

```bash
node --test 'scripts/osm/*.test.mjs' 'scripts/research/*.test.mjs'
```

CI runs them. `workflow.test.mjs` and `centre-workflow.test.mjs` run the workflows' scripts against
stand-ins for the agents. A workflow can import nothing, so what the two share stands in both, and a test
keeps it the same.

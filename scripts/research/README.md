# Dive-site research (#92)

Tools that research Ponor's dive sites on the web one by one, every fact with its source, and
write each site up in our own words into the structure #91 built. A saved Claude Code workflow,
`research-sites`, runs a batch; the scripts here do everything that must not depend on a model:
reading pages, picking sites, checking that each quote is on the page it cites, and filing the
result. The design is `DESIGN.md` §10 (*the research runner*); the rules the agents follow are in
[`brief.md`](brief.md).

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

## Running a batch

In a Claude Code session in this repo, ask Claude to run the **`research-sites` workflow**. It takes
`{ count, repo, model }`, all optional:

- `count` — how many sites, 4 by default and 20 at most: the agents of one run share 200 web searches,
  and a site may use 10. A larger number runs as 20, and the summary says so. A batch of N sites
  starts 1 + 2N agents, and each site costs roughly 7 searches (little-known ones all 10), 10 page
  reads and 4–5 minutes on the subscription.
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

## Committing

The workflow commits nothing. When you are done for the session:

```bash
node scripts/research/commit.mjs
```

It commits everything new or changed in `sites/`, `state/`, `queue.jsonl` and `regions.json` in one
commit (*Research: 23 sites (tier 1: 20, tier 2: 3)*) and pushes. Until then the results exist only
on this machine. When the push fails the commit stays; run it again and it pushes what waits. To
research a finished site again, delete its file in `sites/`; the next commit records the removal.

## Failures

A site whose agent gives up gets a line in `state/failures.jsonl` (`{ key, at, reason }`). After two
failures a batch skips it. To let batches try it again, delete its lines.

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

## Domain lists

[`domains.json`](domains.json) holds domain names only (a domain covers its subdomains):

- `directory` — dive-site directories and booking listings. A value that only one of them gives is
  not published, and their text facts never are. A listed domain is a directory whatever kind the
  researcher wrote, so add one when a result shows a directory labelled as something else.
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
| `page.mjs` | the page reader the researcher must use: robots.txt, refusals, HTML and PDF to text, a 30-day cache, `--part`, `--find`; with `--site <key>` it appends each page it cannot read, and why, to `work/<file>.reads.jsonl` (#129) |
| `queue.mjs` | builds `queue.jsonl` from Overpass and `scripts/osm/classify.mjs`, in tier order |
| `next.mjs` | picks and claims the next sites for a batch, each with the stage it resumes at; claims nothing when the agents' scripts cannot start |
| `preflight.mjs` | loads the scripts the agents run, so a checkout missing a package (`npm install` not run after a pull) stops the batch before it claims a site |
| `check.mjs` | checks a draft's quotes on their pages, applies the publishing rules, derives values and the verdict; a `name` fact must give its `reason`, may not be a translation of a right name, and keeps the part an entry names after its last comma (#129) |
| `finish.mjs` | validates the writer's texts (caps, sources, copy guard, schema) and writes `sites/<file>.json`, with the site's unreadable pages in `effort.unreadable` (one per URL); removes the work files, the reads log included |
| `fail.mjs` | records a site's failure and frees its claim; records nothing when the agents' scripts cannot start, as that is the machine's failure |
| `release.mjs` | hands a site whose web search was refused back to the queue, with no failure logged |
| `commit.mjs` | commits and pushes the waiting results in `ponor-research` |
| `regions.mjs` | lists the region proposals across all results; `--at` says which region a position lies in |
| `closed.mjs` | prints the domains that look closed and reads each closed domain once again, to keep `closed` in `domains.json` current (#133) |
| `brief.md` | the rules both agents follow, and the shapes of the draft and the texts |
| `schema.json` | the JSON Schema of a result |
| `domains.json` | the directory, blocked and closed domains |
| `paths.mjs`, `state.mjs` | where the research repo and its files are; claims, drafts, failures |
| `text.mjs`, `robots.mjs`, `pdf.mjs`, `domains.mjs`, `values.mjs` | the reader's and the check's parts |

The workflow is `.claude/workflows/research-sites.js`, and its two agents are
`.claude/agents/site-researcher.md` (web search and the reader, no WebFetch) and
`.claude/agents/site-writer.md` (no web).

## Tests

```bash
node --test 'scripts/osm/*.test.mjs' 'scripts/research/*.test.mjs'
```

CI runs them. `workflow.test.mjs` runs the workflow's script against stand-ins for the agents.

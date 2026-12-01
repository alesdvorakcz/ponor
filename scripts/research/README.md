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

- `count` — how many sites, 4 by default. A batch of N sites starts 1 + 2N agents, and each site
  costs roughly 5 searches, 10 page reads and 4–5 minutes on the subscription.
- `model` — a model for the research agents only (the writers and the session keep theirs).
- `repo` — the research repo, when it is not the sibling folder.

Batches run in a session the owner watches, under that session's permission mode, and ask before
what that mode does not allow; this repo changes no permission settings. Unattended runs would want
a local allow rule such as `Write(<repo>/work/**)`, with every other write left to ask, in a local
settings file (`.claude/settings.local.json`), never in the committed one.

Several batches may run at once: each site a batch takes is claimed for 6 hours. A batch stopped by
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

A machine that cannot run the scripts is not a site's failure. When a package is missing (a pull
added a dependency and `npm install` has not run since), the batch stops at its pick with *The
research scripts cannot start* and claims nothing, and `fail.mjs` logs nothing. The message names
the script that failed to load and its error. Run `npm install` and start the batch again; if it
still fails, fix that script. A script that crashes on one site's draft is that site's failure (`script crashed: …`), so a
draft that trips a bug is skipped after two tries; delete its lines once the bug is fixed.

## Regions

The writer picks each site's region from `regions.json`, or proposes one. To see the proposals
across all results, with how many sites each covers:

```bash
node scripts/research/regions.mjs
```

Curate them into `regions.json` as `{ "id", "name", "countries" }` entries — an English name, the
two-letter codes of every country the region spans, and a UUIDv7 in lower case as the id (the catalogue
import refuses any other spelling; macOS `uuidgen` prints upper case, so lower it). Until the admin area
(#56) exists this file is the master copy of the region list, and #76 step 3 loads it. Results
already finished keep the proposal they were given.

## Domain lists

[`domains.json`](domains.json) holds domain names only (a domain covers its subdomains):

- `directory` — dive-site directories and booking listings. A value that only one of them gives is
  not published, and their text facts never are. A listed domain is a directory whatever kind the
  researcher wrote, so add one when a result shows a directory labelled as something else.
- `blocked` — never read and never a source (`dive-links.com`, which OSM's bulk import copied).

## The files

| File | What it does |
|---|---|
| `page.mjs` | the page reader the researcher must use: robots.txt, refusals, HTML and PDF to text, a 30-day cache, `--part`, `--find` |
| `queue.mjs` | builds `queue.jsonl` from Overpass and `scripts/osm/classify.mjs`, in tier order |
| `next.mjs` | picks and claims the next sites for a batch, each with the stage it resumes at; claims nothing when the agents' scripts cannot start |
| `preflight.mjs` | loads the scripts the agents run, so a checkout missing a package (`npm install` not run after a pull) stops the batch before it claims a site |
| `check.mjs` | checks a draft's quotes on their pages, applies the publishing rules, derives values and the verdict |
| `finish.mjs` | validates the writer's texts (caps, sources, copy guard, schema) and writes `sites/<file>.json` |
| `fail.mjs` | records a site's failure and frees its claim; records nothing when the agents' scripts cannot start, as that is the machine's failure |
| `commit.mjs` | commits and pushes the waiting results in `ponor-research` |
| `regions.mjs` | lists the region proposals across all results |
| `brief.md` | the rules both agents follow, and the shapes of the draft and the texts |
| `schema.json` | the JSON Schema of a result |
| `domains.json` | the directory and blocked domains |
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

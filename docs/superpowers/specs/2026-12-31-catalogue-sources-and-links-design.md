# What the catalogue stores of the finished research (#236, #196) — design

Issues #236 and the data half of #196. The research of dive sites and dive centres finished on 2026-12-30, and
the import knows one source of places, OpenStreetMap, and nothing about centres. This document says how the
catalogue holds the rest, so that the last change to the shape of stored data is settled before the first public
release. The owner picked every decision marked **(owner)** in conversation on 2026-12-30 and 31. A call of the
session's own is marked *my call*, and the owner may still correct it. **The owner approved it on 2026-12-31.**

**Nothing here runs the import.** It runs once all research has finished and the owner has confirmed it again.

## Intent

A diver who opens Ponor for the first time should find the sites they know, with the pin where people dive, and
a centre that says where it goes. The research holds all of that, and today about 520 places, the right pin of
98 more and every fact about a centre have nowhere to go. #22's rule decides what is urgent: whatever changes
the shape of stored data goes in before release, because every phone then holds a copy of it.

## What the research holds

Counted on 2026-12-31 from the results.

| | |
|---|---|
| Sites from other sources | 519: 447 verified, 71 unclear, 1 not a dive site. 270 from Wikidata, 140 from Submersion's own research and 96 Florida Keys buoys, all three through Submersion's open catalogue; 13 with a position quoted from a web page |
| Named wrecks OpenStreetMap charts with no depth | 164 researched, 73 verified |
| Right place, wrong pin | 98 sites stay *unclear* though a published fact shows that people dive there: 83 OpenStreetMap tags for diving, 12 wrecks and 3 from other sources |
| Banned places the import would leave out | 16 wrecks |
| Centres | 1,993 results. 1,391 centres gain at least one value in a field that is empty today |
| Centres that closed or have nothing to do with diving | 62 |
| Centres whose website needs a person's word | 104: at 61 the one we hold is dead and another was found, at 83 only the name speaks for the one found, and 40 are both |
| Sites a centre offers to dive, near it | about 11,400 at 1,086 centres, at most 82 at one |
| … of those with a position today | 1,273 pairs: 416 centres, 574 sites, at most 20 at one. 131 pairs rest on a website only the name speaks for |
| … with coordinates printed on the centre's own page | 71 at 9 centres; these were never matched with the sites we know |

## Goals

- Every verified site of the research is in the catalogue, from whatever source its position came, and says
  where that was.
- A place two sources hold is one place, and the id divers' dives point at never changes.
- A pin the owner confirmed is right stays right when the import runs again.
- A centre has its missing contacts, services and agencies, and the sites it goes to.
- A later import keeps all of it up to date, and never undoes what a person decided.
- Every source is credited where OpenStreetMap is.
- A second run over the same sources writes nothing.

## Non-goals

Not in this document: the list on the centre's page, #196's screen half. It is in v1 too (owner), and starts
with a board on the canvas once PR 1 is in. Not before the release: editing links in the admin area; proposing a
new pin when several divers' positions agree; comparing places divers share with the sites we know without a
position (#235, listed in #236); what a centre says about itself (`about`) and its evidence for the admin; the
centres we lack that `finds/` holds; the research tool's own improvements (#239), but for the positions below.

**What would make it a failure even if it works:** a centre's list that sends a diver to a wrong place; a
person's word lost to a later import; two pins for one wreck; a place whose source nobody can see.

## Approaches

### Where the centre–site link lives

| | For | Against |
|---|---|---|
| **A. A list of site ids on the centre, with the evidence in a table only the server has — picked (owner)** | The smallest change: one column on a table phones already pull. For all 11,400 links it adds about 190 kB compressed to a full download | A changed link sends the whole centre again. A site's page finds its centres by reading all the lists |
| B. A table of its own that phones pull | The textbook shape; each link has its own stamp | About 480 kB compressed and 23 more pages to a download of 17; a fourth pulled table, with its own tombstones, on every phone for good |
| C. On the server only, fetched when a centre's page opens, as a site's detail is | Nothing on the phone | The list is missing without a network, which is where a diver on a trip opens it |

`dives.gear` is the precedent for A: a set of ids, where whoever reads skips an id they do not know.

### The other choices

- **A wrong pin**: correct it in OpenStreetMap only, let research move pins by itself, or let the system propose
  and the owner confirm. **Propose and confirm (owner).** The first leaves the app wrong until somebody maps it;
  the second puts a wreck wherever one web page says.
- **A place nobody may dive**: leave out all of them, keep only those OpenStreetMap tags for diving, or show
  all. **Show all (owner)**: a diver then learns that diving there is banned.
- **A centre's fact that contradicts what we hold**: replace, file about 1,700 suggestions in the admin's queue,
  or only list. **Only list (owner).**
- **When**: everything that loads data before the release, or only the shape. **Everything (owner)**, so that
  the one import before the release brings the whole catalogue.

## The link between a centre and a site

**On the phone and in the pull**: `dive_centers.site_ids`, a JSON array of site ids, `[]` when there is none, in
the order of the ids so that it never changes for no reason. Whoever shows it sorts it. It is the server's to
write, as `source` is: what a phone sends in it is ignored. **A reader skips an id it does not hold and a site
that is hidden, merged or deleted.** The export carries it with the centre's other columns (*my call*).

**On the server**: `center_site_links`, one row for a centre and a site.

| Column | |
|---|---|
| `center_id`, `site_id` | the key; both reference their tables |
| `origin` | `research` or `person`: who said it last |
| `removed_at` | a person's *it does not go there*; null otherwise |
| `evidence` | for research: what the centre calls the site, the quote, the page and when it was read; `{}` for a person |
| `created_at`, `updated_at` | |

No client role can read it: row-level security with no policy and no grant, as `dive_site_facts`.

- **One function writes the column.** `refresh_center_sites(ids)` renders it for the centres it is given from
  the rows without `removed_at`, stamps `updated_at` only where the list changed, and returns those centres. The
  import, a merge and the owner's function all end with it, so nothing else ever writes `site_ids`.
- **`set_center_site(centre, site, on)`** is the owner's way to add or take off a link in Studio (*my call*, as
  a wrong link has to be removable from the first day). It makes the row a person's. It answers an unknown id
  with `P0002` and a place that is not public with `55000`, as the other admin functions do.
- **The import** sets research's links to what research says now: it adds, refreshes evidence, and deletes its
  own rows research no longer has. It never touches a person's row, on or off. A centre whose result is missing
  because it is being researched again keeps its links.
- **A merge moves them.** `merge_place` gives the survivor the merged place's rows, for a site and for a centre;
  where it has the pair already, a person's word beats research's, and the survivor's row stays when both are
  persons'. The import reads both ends of a pair through `merged_into`, so the next run agrees with the merge.
- **A hidden or deleted site stays in the list**, and readers skip it, so hiding a site changes no centre.
- **At most 200 ids** in the column, in file 8's trigger, as every set has a cap. The longest list today is 82.

**Which links are loaded.** The centre offers to dive the site (`goes_there`), near it (not `abroad`); its
website is proven its own; the site has a position, by a match or a person's yes; and the site is in the
catalogue. The rest wait and are loaded by a later run. That is about 1,140 of the 1,273 pairs until the owner
has answered for the websites only a name speaks for. A site whose coordinates the centre prints is linked when
a site of the catalogue with the same name lies within 200 m, by the comparison below, and listed otherwise (*my
call*). A site with a ban or a warning is linked as any other: its own page says so (*my call*).

## Places from other sources

**A list says where each place came from.** A file in the research repository holds one line a place: our id
(the one in the research key `site:<id>`), the source's word and its own id there, name, position, and the page
or catalogue it was taken from. It is made once from the two pilot files that hold this today, by a script here
(*my call*); another source later means more lines. **Only the name and the position are taken** from a source;
country and region follow from the position, and everything else about the place is what research found.

| Word in `source` | Where from | Credit |
|---|---|---|
| `osm` | OpenStreetMap | as today |
| `submersion` | Submersion's own research | Submersion, ODbL |
| `wikidata` | Wikidata, through Submersion | Wikidata and Submersion, ODbL |
| `fknms` | the buoys of the Florida Keys National Marine Sanctuary, through Submersion | NOAA and Submersion, ODbL |
| `page` | a position quoted from a web page | none of its own: the import adds that page to the sources the place's page lists, where research has not named it (7 of the 13) |

- **Which are loaded (owner):** the verified ones, and any with a ban. An unclear one waits and is listed. A
  result of `no` without a ban is not loaded, and hides a place loaded before, as it does for OpenStreetMap's.
- **The id is kept.** The place is created under the id research has used from the start.
- **Provenance.** `catalogue_provenance` gets a row under the source's word and id, beside research's, and
  DESIGN.md §5's rule decides each field on every later run as for OpenStreetMap. One thing differs: where the
  list says otherwise than a person's correction, that is only listed and never filed, because the admin area
  calls everything the import files OpenStreetMap's (*my call*). A place that leaves the list is only reported.
- **A listed place nobody has researched yet** is not loaded.
- A result under `site:<id>` whose id is not in the list is of a place a diver added, and is treated as today.

**Two sources, one place (owner).** Before a place is created, it is compared with the places of the other
sources near it, in both directions, by the names the research tool compares (`names.mjs`), other names and
corrected ones included, and by the pin the place would have, a confirmed one if there is one.

| | |
|---|---|
| The same name, spelling aside, within 200 m | One place, joined by the import itself |
| The same name within 5 km; or, within 5 km, a name that is only alike, or one many places share (*Lighthouse*, *Wreck*); or two such places at once | The one not in the catalogue yet waits for the owner's yes or no, which is kept for good. When neither is, OpenStreetMap's goes in and the other waits |
| Otherwise | Two places |

Today nothing is joined without a question, and four places ask: the Vandenberg, the Amesbury, the Alligator and
the P31.

- **A yes says which pin is right (*my call*)**, and that pin is then a confirmed one (*Positions*).
  OpenStreetMap's is not always the better: its Vandenberg stands on a whole minute, 1.1 km from the buoy. In a
  join without a question OpenStreetMap's pin is taken, as the two are at most 200 m apart.
- A joined place keeps the id that is in the catalogue already, or ours when neither is. It has a provenance row
  for each source, and its values are laid over each other: the list's, then OpenStreetMap's, then research's.
  Its `source` is then `osm`.
- **When research has a result under both keys, a verified one counts before any other, and then the newer one
  (*my call*)**: whole, with its verdict, texts and facts. The other is listed when it says something about a
  ban the first does not.
- **The dry run lists every join**, and a *no* recorded then prevents it. Once written, the import does not take
  one apart.
- Two places that are both in the catalogue already are never joined by the import: it lists them for
  `merge_place`, as it lists a redrawn element today. Places divers added are not compared here (*my call*): the
  import lists nothing about them, and none is changed.

## Wrecks and bans

- **A named wreck OpenStreetMap charts with no depth, or deeper than 40 m, is a candidate once it has a
  result**, and goes in under the rule of the other wrecks. One without a result stays out and is not listed, as
  there are thousands. The research queue does not start to collect them.
- **A documented ban means the place is shown with its notice, whatever the verdict (owner).** One rule for
  sites, wrecks and other sources. The *Terror* and the *Erebus*, under one closure, both go in, though research
  called only one of them a dive site. In all 16 wrecks go in by it that would have stayed out.

## Positions

**The owner confirms, the system proposes.** For each of the 98, a session prepares the pin we have, each other
position with its quote and page, and how far apart they are. About 78 have the figures in the researcher's
note; about 20 pages are read again. The owner answers one of three things:

| Answer | What the import does |
|---|---|
| This position | the pin goes there, and country and region follow |
| OpenStreetMap's is right | the pin stays |
| Cannot tell | nothing; the place stays as it is |

After either of the first two the place counts as verified, as the pin was the only doubt (*my call*); the 12
wrecks and the 3 places from other sources among them are then loaded.

**A confirmed pin outranks every source.** It is kept as the owner's own row in `catalogue_provenance` (the word
`owner`), laid over all others. When OpenStreetMap moves its pin later, the change is listed and filed as a
suggestion, as a change under research's value is today, so the owner hears of it and decides.

**Research says positions in a field of its own.** A site's result gets an optional `positions`: latitude,
longitude, the quote and the page, checked like any quote. Results from before it stay valid. Research itself
still moves nothing.

**What divers say is kept already**: a corrected position sent to everyone is a suggestion with its author, and
one kept to oneself stays the diver's alone and is never counted. Proposing a pin where several agree can
therefore come later without a change to stored data.

## Centres

**An empty field is filled (owner)**: website, phone, e-mail, address and opening hours, from published facts,
and only where the website is proven the centre's own. **Services and agencies are joined**: what research found
is added, nothing is taken away. In every other field what we hold stays, OpenStreetMap's value or a person's,
also where a person emptied it.

**A contradiction is only listed (owner)**, by `centre-review.mjs`. It is not in the admin's queue and changes
nothing.

**A value research has filled in stays when OpenStreetMap gives another one later (*my call*)**: it stood on the
centre's own website. OpenStreetMap's is filed as a suggestion, as its change under research's value is for a
site today. Its other changes to a centre are applied or filed as they are now.

**Two questions wait for the owner's word** and apply once given:

| Question | Yes | No |
|---|---|---|
| Closed, or nothing to do with diving? (62) | not loaded; one in the catalogue is hidden, as a site found not to be one is | loaded as any other |
| Is this website the centre's own? (104) | its facts and links count as proven, and it replaces a dead one, above OpenStreetMap's | nothing from it is used, also where one of our contacts stands on it |

It is one question a centre, also for the 40 that are on both lists (*my call*). Until it is answered, the 21
whose new website is proven by something we hold are filled from it and keep the dead address; nothing is taken
from the others.

Research's last word on a centre has a provenance word of its own, `centre_research` (*my call*): an
OpenStreetMap element can turn from a site into a centre, and its id would otherwise name two rows.

## The owner's answers

One file in the research repository, one answer a line, only ever added to; the last answer to a question counts
(*my call*). It holds the answers to *same place* with the right pin, the confirmed positions, the centres to
leave out and the websites. A small command writes it, so the owner answers in conversation and a session
records it. The import reads it and never writes it. Links between a centre's site and a position keep their
answers where they are, in `places.mjs answer`.

An answer that names something the sources no longer have is listed and does nothing.

## Licences

Read in their own texts on 2026-12-30. This is the session's reading and not a lawyer's.

- **OpenStreetMap and Submersion: ODbL 1.0.** Both ask for a credit and for the notice of the licence, and a
  public database made from them has to be offered under the same licence. All public sites and centres are
  therefore ODbL, as they are today. Divers' dives, accounts and places kept private are not part of it.
- **A copy as a file is made when somebody asks (owner).** The licence asks for an offer, not for a page to
  download from.
- **Wikidata: CC0.** It asks for nothing. It is credited all the same.
- **The Florida Keys buoys**: work of the US Government, with no licence stated on their page. Credited.
- **Wikipedia and Wikivoyage: CC BY-SA 4.0.** Facts are free to use, and Wikimedia's contributors waive the
  right to the database. Our texts are written in our own words and name the page they rest on. They get no
  licence line of their own (owner, who knows that 807 places have a text that rests on these two alone).

**Where the credit stands.** On a place's page in the app, in the line that credits OpenStreetMap today, in
English and Czech, by the word in `source`; on the website in its foot and on *What is Ponor*, where today
OpenStreetMap alone is named. An app that does not know a word shows no line, so **the credits are in the
TestFlight build and on ponor.app before the import runs**, and so in the first public release. The export
carries `source` as it does today.

## The reset and a second run

- **A second run over the same sources writes nothing**, for places, links, facts and stamps.
- **The reset puts every imported place back to what its sources said**, whichever they are. It takes nothing
  out: #236 says *takes them out again*, which was never what the reset does. A place is imported when any row
  but research's own or the owner's names it. The links of imported places are cleared and the next import loads
  them again; a person's links on a test project are test state too.

## Constraints

- One change to stored data, in two migrations: file 17 on the server and Drizzle 0023 on the phone. All else is
  scripts, text and the app's credit lines.
- **The owner pastes *Applying #196* before PR 1 is merged**, as for #144: ponor.app goes out at the merge, and
  a build that knows a column refuses a row without it (`fromWireRow`). An older build drops the column and
  keeps syncing. (Corrected while planning: this said the order did not matter.)
- Phones that pulled a centre with a build that has no such column have to get it again after they update, by
  the rule of DESIGN.md §10 for a pulled column, in the narrower form of 0022, for the account's download and a
  guest's.
- The repository is public: no quote, no result and no centre's contact goes into it, tests included.
- Every change is tested against a throwaway Postgres, with a first run, a second that writes nothing, and a
  reset.

## In what order

| PR | What | Stored data |
|---|---|---|
| 1 (#196) | `site_ids`, `center_site_links`, the two functions, the merge; on the phone the column, its type and the export, with no reader yet | file 17, with additions to files 2, 8 and 10 and *Applying #196* in `supabase/README.md`; Drizzle 0023 |
| 2 (#236) | the list of other sources, one place from two, wrecks without a depth, bans, the answers file, the credits in the app and on the website | none |
| 3 (#236) | `positions` in research, confirmed positions in the import, the 98 prepared for the owner | none |
| 4 (#236) | centres' facts, the two questions about centres, the links | none |

1 can be built beside 2 and 3. 4 needs all three. **All four, and the import after them, come before the release
(owner).** If 3 or 4 is late, the release need not wait for it, because they change no stored data and no build:
the import can run once more later.

**The list on the centre's page follows PR 1 and is in v1 (owner)**: a board first, then a PR of its own, which
closes #196.

**Then, before the import runs, the owner**: pastes *Applying #196*; answers the 4 doubles, the 98 positions,
the 62 centres and the 104 websites; reads what `review.mjs` lists (#109, put off until now); has the TestFlight
build with the credits; and confirms the import. Whatever is not answered by then simply waits for a later run.

**After the release**, each on its own: links in the admin area, a pin proposed where divers agree, divers'
places compared with the sites without a position (#235), and what a centre says about itself.

## Left to the builder

The names of files, columns inside `evidence` and commands; how a place's research is found once it has two keys
(by place, not by key); the words of the credit lines, which the owner sees in the PR; how the lists are laid
out for the owner to answer; and the import's printed summary, as long as everything that waits, was joined or
was left out is in it.

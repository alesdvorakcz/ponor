# The catalogue import and reset (#76 step 3)

Two commands the owner runs against the project:

- **`import.mjs`** loads OpenStreetMap's dive sites and centres, the dive sites other sources have
  (#236), the research results in `ponor-research` for both and its region list into the catalogue, and which sites
  a centre goes to (#196). Every place keeps its id across runs, through `catalogue_provenance`. Run again later, it adds new places and new research, and keeps
  every correction made since.
- **`reset.mjs`** puts every imported place back to what its sources said at the last import and
  clears the test state hung on imported places. It runs only on a project marked as a test project.

DESIGN.md §5 says why the catalogue is seeded this way, and §10 records the decisions behind these
two commands.

## Set-up, once

1. **Paste *Applying #76*** (`supabase/README.md`) before the first import, and ***Applying #93***
   before the first import after #93. The import writes those columns (#93's are `source` and
   `field_sources`) and stops, writing nothing, without them.
2. **An env file outside the repository**, for example `~/.config/ponor/catalogue.env`:

   ```
   PONOR_DATABASE_URL=<the Session pooler connection string, password filled in>
   PONOR_DATABASE_CA=<the absolute path of the project's CA certificate>
   ```

   - The connection string is the dashboard's **Session pooler** string (*Connect*). The direct host
     is IPv6-only on the free tier, and the transaction pooler (port 6543) is not supported.
   - The certificate comes from *Project Settings → Database → SSL Configuration → Download
     certificate*. The scripts verify the server against it and refuse a remote host without it.
   - A password holding any of `@ # / ? % :` must be percent-encoded in the string (`%40` for `@`).
   - Keep the file outside this tree. `.env.*` is ignored here, but a file outside the tree cannot be
     committed at all. The scripts never print the connection string or anything in it.
   - When a connection fails the scripts print only its code. `SELF_SIGNED_CERT_IN_CHAIN` or
     `ERR_TLS_CERT_ALTNAME_INVALID` means the server's certificate did not match the CA file (the wrong
     certificate, or not the pooler string); `28P01` means a wrong password.
3. **`ponor-research` next to the main checkout** (`scripts/research/README.md`), or `--repo DIR`.
   The import refuses to run when that folder, or its `regions.json`, is not there: read as "no
   research", a wrong folder would insert places research rejected and retire every region.
4. **For the reset only:** mark the project (`supabase/README.md`, *Marking a project as a test
   project*).

## Importing

```bash
node --env-file=$HOME/.config/ponor/catalogue.env scripts/catalogue/import.mjs            # dry run
node --env-file=$HOME/.config/ponor/catalogue.env scripts/catalogue/import.mjs --write
node --env-file=$HOME/.config/ponor/catalogue.env scripts/catalogue/import.mjs --input saved.json --write
```

It asks Overpass for the same query `scripts/osm/measure.mjs` measures with (2–3 minutes), or reads a
saved answer with `--input`. A partial or empty answer stops it before it connects. Every research
result is checked against its schema (`scripts/research/schema.json`, `centre-schema.json`), and one bad file
stops the run and names the file.

**Without `--write` nothing is written.** The run prints what it would do: places per table (new,
updated, unchanged), research layers, provenance rows, regions, and the lists below. With `--write` it
does that in one transaction, and says how long it took. All reading and deciding happens before the
transaction opens.

**Nothing written in between is overwritten.** Each row is written only if it still carries the
`updated_at` the run read, and a source key is never moved to another place. A run that finds a row
changed since it read it — the admin edited a place in Studio, or another import wrote first — is
refused whole. Run it again.

**The `updated_at` phones pull by is stamped last.** A phone's pull reads up to a minute behind its own
clock (file 4), so a row that became visible more than a minute after its stamp could be skipped for
good. A first load uploads several megabytes, which a slow connection can take a while over. So the
rows are written first, and then one statement per table stamps every row the run wrote. If more than
30 seconds pass between that stamp and sending the commit, the run rolls back and writes nothing. Run
it again. The commit's own round trip comes on top, well inside the minute. If the connection fails
while the commit is on its way, the run says the outcome is unknown; a dry run shows what landed.

### What a run decides

- **A new place** (an OSM element with no provenance row) is inserted with a new UUIDv7, a provenance
  row for OpenStreetMap, and one for research when it has a result. It has no creator
  (`created_by` null) and is approved at once (`approved_at` set, `approved_via` `import`), so every
  diver sees it without a review (#54); like every public place it is corrected through suggestions the
  admin applies (§5). Its `source` is `osm`, which is how a phone knows to credit OpenStreetMap (#93).
- **A place imported before** is decided field by field, against what the last run wrote:

  | The place now | The sources now | The run |
  |---|---|---|
  | as the last run wrote it | anything | takes the sources' value |
  | changed since | say what the place holds | nothing to do |
  | changed since | unchanged | keeps the place's value, lists it as a *kept correction* |
  | changed since | changed too | keeps the place's value, lists it as *both changed*, and files the sources' value as a suggestion |

  `status` is one of the fields, so a place the admin hid stays hidden. So is `source`: a place
  imported before #93 has none in its last values, and the first run after it lists nothing for it.
  Where *Applying #93* already wrote `osm` the sources say what the place holds; where the place holds
  none it takes the word. Either way its last values learn it.
- **A disagreement becomes a suggestion** in the review queue (#54): a both-changed field, and an
  OpenStreetMap change under a value research set (below). The proposed value is the one the run would
  have written: the sources' for a both-changed field, OSM's own for one under research. A run files at
  most one suggestion per place, in `site_edits` or `center_edits`, holding every such field of that
  place: nobody's (`suggested_by` null), `origin` `import`, and the source key (`node/123`) as its note.
  A position goes as `latitude`/`longitude`, as a diver's would. It is written in the run's one
  transaction, so a run refused whole files nothing, and a dry run counts what it would file. The
  import files on any place it decides, whatever its status: a hidden one is still the admin's to
  correct.
  A filed field's last value advances to what the source said this run, like any other field's, so the
  next run files nothing for it until the source changes it again. If the admin rejects the
  suggestion, the place keeps its value, and the run lists it as a *kept correction* from then on; if he
  applies it, the place, the sources and the last value agree.
  **Only fields a suggestion may propose are filed** (`suggestible_fields`, file 6; `fields.mjs` holds
  the same list, and a test holds the two together). A disagreement on any other field (`status`,
  `region_id`, `research`, `notice`, `source`, `min_depth_m`), or a position the sources no longer give,
  is listed and marked *held*: it keeps the source's previous value as its last value, so it is listed
  again on every run. A source's word on those is the admin's to take in Studio. OSM's change to a
  field whose both-changed value the same run files is held too, and the next run files it.
- **A place merged into another, or deleted, since the last import is left as it is**, even when its
  sources change, and listed. Following its sources would only send every phone a changed copy of a
  row nobody sees. Only the reset brings it back.
- **Research wins over OpenStreetMap**, except position and country, which stay OSM's. Research never
  moves a place; it writes a review note. It gives a place another name only where a published fact
  says OSM's is wrong, or gives one in Latin letters where OSM has none (#120). OSM's name then becomes
  one of its other names, and a wreck's own name follows. A name in another script is always one of a
  place's other names when the place goes by its English one.
  Where research found nothing (a null, an empty list), OSM's value stays — except research's verdict
  word (`research`), which replaces OSM's dive-links mark once a site has a result, even where a `no`
  gives none. An OSM change under a value research set is listed and filed as a suggestion, like a
  both-changed field, unless OSM came round to what the place or research says. A corrected name is
  measured from the name OSM had when the site was researched, so a name OSM has changed since then is
  filed even at the first import; once a run has applied the correction, from OSM's last name as well,
  so the filing is not repeated.
- **Unchanged inputs write nothing.** No `updated_at` moves, so no phone downloads anything again.

### Research results

- They apply to sites. A result whose OSM element is gone, or is now a centre, is listed. One for a
  site the admin marked goes in all the same (*Marked sites*, below).
- **Verdict `no`**: a place not yet imported is left out; an imported one is hidden. Dives keep their
  name snapshot (§5). **Unless diving there is banned** (notice `prohibited`): §10 shows a ban rather
  than hiding the place, so it goes in, or stays, `active`, with the notice and no research word
  (`research` null, a dive-links place's `unclear` included: research found the ban, and *unconfirmed*
  on top of it says nothing more). Runs before #93 hid these places, and kept the dive-links mark under a
  `no`; the first run after it brings them back without the mark, and lists nothing for it.
- **Verdict `unclear`**: imported, marked `research = 'unclear'`. The 892 sites OSM took from
  dive-links.com are imported as `unclear` until research reads them; its verdict then replaces the
  mark.
- **A named wreck with no diving tag** goes in only when research says `verified`, or when diving there is
  banned: a ban is shown whatever the verdict (#236). A wreck charted deeper than 40 m or with no depth is
  no candidate by its tags, and the research queue does not collect it; once it has a result all the same,
  it goes in by this rule. One without a result is not listed, as there are thousands.
- **The researched description** goes into `dive_sites.description`, which every phone holds.
  History, highlights, hazards, conditions, variants and sources go into `dive_site_details`, which a
  phone fetches on demand, with `field_sources` (#93): the numbers of the sources behind the
  description, behind each field research's published facts speak to (keyed by research's own field
  names), and behind `suitable_for` (the facts in `suitable_for_basis`); a compact column's only while
  the place holds research's value there, not an admin's correction or OSM's. The first run after #93 sees
  every stored detail row as changed, once, and writes them all. Facts with their evidence go into
  `dive_site_facts`, and research's doubts into `dive_site_review_notes`. Those last two stay on the
  server.
- A site's facts and research notes are replaced when its result is a new research pass. The admin's
  notes, and research notes the admin has closed, stay.
- **A result deleted for re-research** leaves the last result in effect until the new one arrives.
- **The region** of a site is the one its position lies in, by the `areas` in `regions.json`
  (`scripts/research/README.md`, *Regions*), researched or not. A place moved since the import takes the
  region and the country of where it is now. A result that names another region of the
  list wins, and the site is listed. A proposal changes nothing until the region is in the list.
  It follows the per-field rule above, so a region the admin set stays, and redrawing an area moves the
  sites nobody touched. Centres have no region.
- **The import loads the region list**: it adds and updates the regions in the file, and retires
  (`deleted_at`) one that left the file once no place points at it, deleted and merged places aside. It
  refuses a file with a key, an id or an area it cannot read, and names the region.
- A research batch may run while the import runs. The import reads the finished results in `sites/`,
  and the next import picks up the rest.

### Places of other sources

`other-places.jsonl` in the research repo holds the dive sites OpenStreetMap does not have (#236,
`others.mjs`): our id, the source and its own id of the place, the name and the position. Only those two are
the source's; everything else about the place is what research found under `site:<id>`. No file is no such
places.

| `source` | Where from | Credited in the app as |
|---|---|---|
| `submersion` | Submersion's own research, in its open catalogue (ODbL) | Submersion |
| `wikidata` | Wikidata, through that catalogue | Wikidata and Submersion |
| `fknms` | the buoys of the Florida Keys National Marine Sanctuary, through it as well | NOAA and Submersion |
| `page` | a position quoted from a web page | the page, which the import adds to the place's sources |

- **A build that does not know a word credits nobody**, so a new source needs its line in the app and on the
  website first.
- **A verified place goes in**, under the id the list gives it, and so does one under a ban. An unclear one,
  or one nobody has researched, waits and is listed. The per-field rule then decides it like any other, with
  the list where OpenStreetMap stands. Where the list says something else than a correction, that is listed
  and marked *held*, and never filed: the review queue calls the import's suggestions OpenStreetMap's.
- **A place both have is one place.** Before a place is added, its names and its pin are held against
  OpenStreetMap's sites (`same-place.mjs`):

  | | |
  |---|---|
  | the same name within 200 m | one place, joined by the run and listed once |
  | the same name within 5 km; a name only alike, or one many places share, within 5 km; several that could be it | the one the catalogue does not hold yet waits for the owner's answer. When it holds neither, OpenStreetMap's goes in |
  | anything else | two places |

  A joined place keeps the id it has in the catalogue, or takes the list's. It follows OpenStreetMap from
  then on, its `source` is `osm`, and it keeps a provenance row for each source, by which every later run knows
  it, whatever the two are called by then. **A dry run lists every place it would join**: a *no* recorded before
  the write keeps two places apart, and no run takes a join back (a later *no* is listed). An element that waits
  takes a new place joined to it along. A wreck that is not going in itself keeps nothing waiting. A place of
  the catalogue whose element is gone is still held against the lines, where it is now, and can be joined.
  Places are compared by the pin the owner confirmed, where there is one.
  Two places the catalogue already holds are listed for `merge_place`.
- **Which research of a joined place counts.** The run that joins the two takes a verified pass before any
  other, then the newer. From then on the one it took stands until a pass newer than both comes, whatever that
  one says: not when the line leaves, the element goes, or a pass is taken out to be made again. The list's
  row remembers how far research was read (`read_until`). A ban only the other one knows of is listed on every run.
- **An element redrawn** under a new key becomes the place's own by the owner's yes about the new one, once the
  old one is gone. A yes about any other element than the one a line is joined to is listed.
- **The lines are not held against each other.** Whoever adds lines of another source looks for doubles among
  them first; the first list was checked when its sites were taken.
- **A line is known by our id**, which its provenance row holds (`our_id`), whatever the id of the place is. The
  row also keeps the elements the place followed before they were drawn anew (`drawn_from`). Where its source or the
  source's id is put right, the place stays and its old provenance row goes. An id that is another place's is listed
  and imported nowhere.
- A place that left the list is listed and left as it is, with its research.

The list is made once, from the files that held this before, with `build-others.mjs` (`--write` adds what is
missing and changes no line there is). A further source is further lines, and its word in `others.mjs`.

### Dive centres

The research of a centre (`centres/` in `ponor-research`, #235) fills the fields OpenStreetMap leaves empty:
website, phone, e-mail, address and opening hours. Its services and agencies are added to OpenStreetMap's. Only
published facts count, and only from a website **proven the centre's own**: we held its address, a contact we
hold stands on it, or the owner said so. Nothing else of a centre comes from research.

- **What we hold stays**, OpenStreetMap's value or a person's, also a field a person emptied. Where a centre's
  pages say otherwise, `scripts/research/centre-review.mjs` lists it. Nothing of it goes to the review queue.
- **What research filled in stays research's** when OpenStreetMap gives another value later; that one is filed as a
  suggestion, unless it is the same phone or website written otherwise. A later pass changes it, or takes it back
  when it no longer finds it. A field a person emptied then stays empty for the passes that find it again.
- **Opening hours are all the lines there are**, joined by `; `, as most websites give them day by day. When they
  would not fit, the field stays empty: half a week says the wrong thing.
- A result that is not there was taken out to be made again, and leaves everything as it is. A centre OpenStreetMap
  no longer has still hears its research and the owner.

Research's word is a provenance row of its own, `centre_research`, because an element can turn from a site into a
centre.

**The sites a centre goes to** (#196) are written to `center_site_links`, and `refresh_center_sites` makes each
centre's `site_ids` from them (`supabase/README.md`, file 17). A link needs all of this:

- the centre's page says that it goes there, not on a trip abroad, and its website is proven its own;
- the site has a position: a place in `places/` is linked to it (`scripts/research/README.md`), or the page prints
  coordinates within 200 m of a site of that very name. Printed ones farther off, or under a name many places
  share, are listed;
- the centre is shown, and the site is in the catalogue. Merges are followed on both sides.

A link a person made or took away is never touched. One of research's goes only when every result it is from
(`evidence.centres`; two centres may have been merged) was read and none gives it any more. Only sites the import
knows are looked at for printed coordinates, not those divers added.

### The owner's answers

`answers.jsonl` in the research repo holds what only the owner can decide, one answer a line, only ever added
to; the last answer to a question counts (`answers.mjs`). He answers in conversation, and a session records it:

```bash
node scripts/catalogue/answer.mjs same_place <our id> osm:node/1 yes --pin osm --write   # or --pin ours, or no
node scripts/catalogue/answer.mjs position osm:node/1 here --lat 35.93 --lon 14.5 --url <its page> --write   # or moved, keep, unknown
node scripts/catalogue/answer.mjs one_place osm:node/1 osm:way/2 yes --write                                 # or no
node scripts/catalogue/answer.mjs leave_out osm:node/3 yes --write                                           # or no
```

Without `--write` it says what it would add. *Whose pin is right* is part of a yes: with `ours` the place takes
the list's position. An answer about a **position** settles a place whose pin research doubts:

| Answer | What the import does |
|---|---|
| `here` | the pin goes there |
| `moved` | the pin goes there, and the place stays what research called it: nobody was found to dive there |
| `keep` | the pin goes on following its source: OpenStreetMap, or the list for a `site:` key |
| `unknown` | nothing; an earlier answer about the same key is taken back |

After `here` and `keep` the place counts as `verified`, since its pin was all that was doubted, so a charted
wreck or a place of another source goes in. That holds for research made before the answer. A pass made later
speaks for itself, and one that finds no dive site always does. `disputed.mjs` lists the places to ask about,
each with its pin, every other position its pages give and how far that is:

```bash
node scripts/catalogue/disputed.mjs   # those not answered yet; --all for every one
```

It quotes other people's pages, so its output stays out of this repo.

**A confirmed pin outranks every source.** The place's country and region follow it, and the page it is from
joins the place's sources. It is kept as a provenance row of its own (`owner`), with that page and with which
answer it is from, and stays until a newer answer says otherwise, also when the line or the element is gone.
Of several answers about one place's pin the last one given counts, also when they were about two places the
admin has merged since; a yes changed to a no takes its pin back and leaves the two joined. **Without the file
of answers the import stops** once the catalogue holds such a row: every *no* would be forgotten, and a join
is not taken back. When OpenStreetMap moves its pin later, that is listed and filed as a suggestion. An
admin's own position stays over it. An answer that can change nothing is listed with the reason: the sources
no longer have its place, it is about the position of a dive centre, or the place waits to be told from
another first.

**`one_place`: are two of OpenStreetMap's sites one?** A mapper drew a reef's outline over its point, or the buoys
above a wreck. What a `yes` does depends on what the catalogue holds:

| The catalogue holds | What the import does |
|---|---|
| both | merges the first into the second, by the function the admin's own merge calls (`merge_place`), in the transaction of the run: dives, divers' versions, reports and the links of dive centres go along, and so do places merged into it before |
| one of them | that one stays, whichever way round the answer is, and the other is not imported: nothing has to move |
| neither | the second goes in, and the first is not imported |

- **No run takes a merge back.** A dry run lists every one, and a `no` recorded before the write keeps the two
  apart; one that comes later is listed. The reset takes merged places apart, and the next import merges them again.
- **A contradiction stops it.** What hangs together by a `yes`, of `same_place` too, or by a merge the admin made, is
  one; a `no` between any two of that leaves all of them as they are, and the answers are listed. That holds for a
  `no` about two that were merged before it, too: what came of the mistake is not merged any further. A site the
  catalogue does not hold is then imported as any other, since it may be the right one.
- **Of several, the one to stay** is one that an answer names as the second and none as the first. One that would not
  be shown cannot stay (research found no dive site there or has not verified the wreck, the owner left it out, the
  admin hid it); then the next one does. A hidden place is not merged.
- **Nothing is merged on a guess**, neither into a new place nor into one a line of the list only seems to be. Where
  a new one has to go in beside one that is there, both are shown until the next run merges them, and it is listed.
- **What the owner said of a place that is merged** counts for the one it went into, as after a merge by the admin.
  Of a site that is left out only a `same_place` yes does: an answer about its position is listed, to be given about the
  one that stays. A no is followed further: the run does not guess a line that is not one of them to be another of them.
- Its research is not used. A ban only that one knows of is listed on every run, also when the answer was taken back.
- An answer that does nothing is listed with the reason: a place that was deleted, is hidden, is a dive centre, or
  that no source has. Two that are both one with a site no source has are one all the same.
- The two are found with `scripts/research/review.mjs --only duplicate,same-name`. A line of the list of other
  sources and an element are asked about by `same_place` instead.

**`leave_out`: does a site or a dive centre not belong in the catalogue?** A club, a shop or a building that a mapper
tagged with the sport is no dive site; a centre may have closed, or have nothing to do with diving. After a `yes` it
is not imported, and one that is in is hidden, whatever else is known of it. A `no` brings it back.

Two questions come up about **dive centres** (below). `centre-questions.mjs` lists the ones to ask, each with what the
research read and the command that answers, and like `disputed.mjs` its output stays out of this repo:

```bash
node scripts/catalogue/centre-questions.mjs
node scripts/catalogue/answer.mjs leave_out osm:node/5 yes --write                              # or no
node scripts/catalogue/answer.mjs website osm:node/5 yes --url https://kelp.example --write      # or no
```

| Question | `yes` | `no` |
|---|---|---|
| `leave_out` (above): closed, or nothing to do with diving? | not imported; one that is in is hidden | imported as any other |
| `website`: is it the centre's own? | its facts and links count, and it replaces a dead one, above OpenStreetMap's | nothing from it is used, also where a contact of ours stands on it |

A `website` answer is about that one website, whichever page of it a pass gives. When a later pass finds another, the
centre is asked about again; a `yes` stands meanwhile, until that website is found dead as well. A `yes` never
replaces a website a mapper has put there since the old one was found dead: the run lists that instead.

### Marked sites

The admin area's *Research first* (#148, `scripts/research/README.md`) is an open note on the site. The
import closes it in the same transaction that loads a new research pass for that site, so the admin
finds the facts and the notes beside the place. A mark set after the stored pass asks for the next one
and stays open, and a run closes only the marks it read.

- **A place from OpenStreetMap** is decided as above. If its element is gone meanwhile, or is a centre
  now, the result goes in with OpenStreetMap's last values, and the place is still listed as gone or
  retagged. A site the queue does not hold is researched by the name it goes by here, so where the new
  result says nothing about the name, the one research gave before still stands. A name research never
  gave stays OpenStreetMap's or the admin's. The one it gave is then kept in the catalogue only, no
  longer in the result: an import into an empty catalogue takes OpenStreetMap's.
- **A place a diver added** has no OpenStreetMap element, so its result is keyed by our own id
  (`site:…`), and so is its provenance row (source `research`).
  - **In review**, it gets the details, the facts and the notes, and its row is not touched: until the
    admin decides, it is its creator's. The next import after the approval fills the row.
  - **Public**, research fills in what the place does not hold: the description, other names, depths,
    entry, types, *suitable for*, the water, the year a wreck sank, research's word, the notice and
    the region (research's, else the one its position lies in, with or without a country on the
    place). What it filled in follows later passes by the rule above; a value the admin changed since
    stays, and a field the admin emptied of research's value stays empty. Emptying any other value
    lets research fill it in.
  - **What the place already says stays**, and stays the place's own when research says the same: a
    later pass that says something else does not move it. Where research says something else, the
    field is listed, on every run, and no suggestion is filed: the review queue shows the import's
    suggestions as OpenStreetMap's. Research's sources are not credited with such a value
    (`field_sources`). Where one end of the depth is the place's own and research's other end does not
    fit it (a shallowest below the deepest), research's is left out and listed too.
  - **Its name, position, country and status are never changed.** Another name research gives is
    listed. With a verdict `no` the place is listed for the admin, not hidden, and gets no research
    word.
  - A place deleted, merged or made private since is left alone and listed, with its mark.

### What it lists

Before the lists it counts the suggestions it files. Places are listed by our id and their source key
(`node/123`, `wikidata_Q1`), at most 20 per list but for the two that want the owner before a write:

- kept corrections;
- both changed, each filed as a suggestion unless marked *held*;
- OSM changed under a research value (not counting `region_id`, `research`, `source` and `status`,
  whose OSM values are our own, or what a corrected name built from OSM's values), filed the same way;
- names corrected by research in this run, with the old and the new name;
- imported sites whose region comes from research, not from their position;
- hidden by research;
- on places divers added: what research says otherwise, a verdict of `no`, and results that cannot go in
  because the place is gone, merged or private;
- gone from OpenStreetMap (left as they are; the admin decides);
- likely the same place under a new OSM key: a mapper redrew a node as a way, so the new key was
  added as a new place next to the old one (same name or one of its other names, within 200 m). The
  admin merges them;
- merged into another place, or deleted, since the last import (left as they are: only the reset
  brings a place back);
- retagged between site and centre (left as they are, but for a marked site's result);
- one place from two sources, joined by this run, with both names: all of them;
- the same place or two: every question the owner has not answered, with both names and the distance;
- one place that is two in the catalogue, for the admin to merge;
- a ban only the research that does not count knows of, of a joined place or a merged one;
- on the list of other sources: places whose id is taken, places that left it, and answers about a place
  nobody has any more or that came after the join;
- sites and dive centres left out on the owner's word, not imported or hidden;
- places merged on the owner's word: all of them; and those not imported for being one with another;
- coordinates a centre prints that may be one of our sites, and sites it goes to that the catalogue has not;
- left out (verdict `no`, unverified charted wrecks, unverified places of other sources);
- research results with no OSM site;
- regions gone from the file but still used.

## Resetting

After #93's paste (`supabase/README.md`, *Applying #93*), run the import before any reset: a reset first
leaves `source` empty on every imported place until the next import.

```bash
node --env-file=$HOME/.config/ponor/catalogue.env scripts/catalogue/reset.mjs            # dry run
node --env-file=$HOME/.config/ponor/catalogue.env scripts/catalogue/reset.mjs --write
```

**It refuses unless the project is marked** (`supabase/README.md`). It asks the project, not a flag,
and it asks again inside its transaction. On a marked project it:

- **puts every imported place back** to its sources' last values, as the import wrote them (`status`
  included). It undoes merges and tombstones (`merged_into`, `deleted_at` cleared). A place's id
  never changes. A place is also approved again (`approved_at` kept where set, `approved_via` `import` where
  none), and `rejected_at` and `rejection_note` are cleared. Dives a merge moved to the survivor stay there (§5: there is no un-merge). Only rows
  that differ get a new `updated_at`;
- **deletes the review-queue rows on imported places**: `site_edits`, `center_edits` (#54),
  `site_duplicate_suspicions`, and `reports` (#57) in any state — the suggestions the import filed go
  with them. #56 added no table of its own that needs clearing (`admins` is not research's, and the research mark is a review note, cleared below);
- **clears divers' versions of imported places** (`place_versions`, #55): each is emptied (`fields` and
  `waiting`) and tombstoned, so a phone drops it on its next pull, and stamped last, with the places it
  belongs to. The dry run counts them;
- **deletes research's server-only rows of imported sites**: `dive_site_facts` and every
  `dive_site_review_notes` row, the admin's too, so #56's queue can be tested more than once per
  research batch;
- **deletes the links between dive centres and sites** where either is imported, a person's too (#196), and empties
  the lists made from them. The next import writes research's again.

**A place is imported when a source names it** in `catalogue_provenance`, OpenStreetMap or another; research's
and the owner's rows are not sources (`NOT_A_SOURCE`, `fields.mjs`). A place two sources have goes back to
OpenStreetMap's values, with research's and the owner's over them.

It never touches places divers created (none has a source's row, though a
researched one has research's), dives, `dive_site_details` or `dive_regions`. **Run the import next**: it reloads research's facts and notes, and it gives a place
that had been moved the country and region of OpenStreetMap's position again. Until then it keeps those
of where it was moved to.

## Before the release

1. **Ask the owner** everything the sources leave to him, and record it: the places two sources may both have (the
   list of a dry run), the doubted pins (`disputed.mjs`) and the dive centres (`centre-questions.mjs`). What has no
   answer waits for a later run. `scripts/research/review.mjs` is read too (#109).
2. The list of other sources is written and committed in `ponor-research` (`build-others.mjs --write`), and builds
   that credit them are out.
3. `reset.mjs --write`, then `import.mjs --write` with fresh OpenStreetMap data and every research
   result so far.
4. Decide which places divers created before the release stay public. That is an item on #22's
   go/no-go list; the reset leaves them alone.
5. **Unmark the project** (`drop table public.ponor_test_project;`). From then on only the import
   runs.

**Builds from before #76's second PR cannot download a catalogue this size.** They write a whole
table in one SQLite statement, over its bound-parameter limit (#76). After the first load they still
push, but their catalogue download fails until a build with that PR is installed. That build downloads
the catalogue in pages (DESIGN.md §7.2) and needs the current file 4 on the project first
(`supabase/README.md`, *Applying #76's paged pulls*).

## Tests

```bash
node --test 'scripts/catalogue/*.test.mjs'
```

The pure parts run anywhere, and CI runs them. The rest needs a **local throwaway** Postgres with
every migration applied (`supabase/tests/run.sh fresh` makes one), named by `PONOR_TEST_DATABASE_URL`, and is skipped without it. Those tests empty
the catalogue and refuse any host but `localhost`. They share the database, so run them one file at a
time:

```bash
PONOR_TEST_DATABASE_URL=postgres://postgres:<password>@localhost:<port>/<db> \
  node --test --test-concurrency=1 'scripts/catalogue/*.test.mjs'
```

## The files

| File | What it does |
|---|---|
| `import.mjs` | the import command: inputs → plan → summary → write |
| `reset.mjs` | the reset command and its plan |
| `plan.mjs` | the import's decisions: new places, the per-field rule, marked sites, what it lists |
| `values.mjs` | what OpenStreetMap, another source and research each say about a place, and how they overlay |
| `others.mjs`, `build-others.mjs` | the list of places from other sources, and the command that makes it (#236) |
| `same-place.mjs` | when two sources mean one place |
| `beside.mjs` | the list put beside OpenStreetMap: what is joined, what waits, whose research and whose pin count, and what is remembered of it |
| `answers.mjs`, `answer.mjs` | what the owner decided, and the command that records it |
| `disputed.mjs`, `centre-questions.mjs` | the places whose pin research doubts, and the dive centres, the owner is asked about |
| `centres.mjs` | what the import takes from the research of dive centres, and what the owner decided of them |
| `links.mjs` | which sites a centre goes to, and what to write so that the links say so |
| `jsonl.mjs` | reading both files, a line at a time |
| `research.mjs` | research results as rows of the research tables, and when they are stale |
| `regions.mjs` | the region list, the region a position lies in, and what loading the list changes |
| `fields.mjs` | the columns the import owns, and how two values compare |
| `caps.mjs` | #59's text caps, as the trigger applies them (`caps.test.mjs` holds the two to one) |
| `country.mjs` | the country a point is in, offline, territorial waters included |
| `db.mjs` | connecting, reading the catalogue, writing a plan in one short transaction |
| `summary.mjs` | what the commands print, and errors that repeat nothing from the connection |
| `testing.mjs`, `testing-db.mjs` | the tests' builders and their throwaway database |
| `centre-histories.test.mjs` | the same as the next of dive centres and their links |
| `histories.test.mjs` | fifteen hundred random histories of a few places: no run stops, writes twice, takes an older pass or loses a person's word |
| `fixtures/overpass-small.json` | an invented Overpass answer for the command's tests |

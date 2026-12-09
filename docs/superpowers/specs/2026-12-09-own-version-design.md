# Your own version of a site or centre (#55) — design

Issue #55. The owner approved the canvas board `b55` (page *Work in progress*, strips 1–7) on 2026-12-09,
picking A on strips 1, 3 and 4; on 2026-12-07 he decided that a guest gets the form without a choice (strip 6).
The issue body records the rules (from #31's design) and, under *Decided on the design board*, the picks and
calls. On 2026-12-09 he chose how it is built: the diver's version is laid over the public place where places
are read (*Approaches*, 1 A). A builder check then found that #93's research marks need a rule beside a field
that is the diver's; that look is strip 3b, added to the board and picked A by the owner on 2026-12-09. This document is what a builder plans from. Where the issue's rules and the
board's decisions disagree, the board's decisions win. Where this document makes a call of its own, it says so
(*my call*), and the owner may still correct it.

## Intent

A diver who disagrees with a public site or centre — its position, say — can suggest a correction (#54), and
the admin may decline it. The diver still wants their own logbook to say what they believe. This issue lets
them keep their own values for a place, **visible only to them**, and decide in the same step whether to
suggest them to everyone.

It also keeps a promise #39 broke: DESIGN.md §5 said *divers who disagree with a pin still get precision*
through a dive's own GPS point, and #39 took that point off the dive. A diver's own position for the site gives
the same precision, for every dive there at once.

## Goals

- **One form.** *Suggest a correction* (#54) ends in the chips ***Everyone*** · ***Only me*** under
  ***Who sees your changes*** (strip 1 A). Either way the diver's values apply to them at once; with *Only me*
  nothing is sent, the *Note* block and *everyone can read it* go, and the button is ***Save for me***
  (strip 2).
- **Any field** of the place can be the diver's own — every field the form shows.
- **What reads the diver's version:** their map, the place's pages, the picker and its distances, the Sites and
  Centres directories, the duplicate check, the name a new dive snapshots, Stats' region counts and the
  export. Anything public — the server's search, #43's web pages later — shows the shared place.
- **Each field says its state on the place's page** (strip 3 A): nothing while it matches the public version;
  a muted line *yours* or *yours · waiting for approval* under it while it is the diver's; ***Public version***
  opens the public value in place, and, when the field is overwritten, ***Use the public version*** drops the
  diver's value at once.
- **The server says how a suggestion ended.** Applying or declining it updates the diver's version, so the
  next sync changes the line; a value that now matches the public one folds away, whatever made it match.
- **Suggesting again** sends only what the diver changes in that visit (strip 4 A).
- **Back on the page** the thank-you block says who sees the change (strip 5).
- **A guest** gets the form without a choice (strip 6, the owner's call): their versions live on the phone and
  go up with the logbook at the first sign-in, unsuggested.
- **A late edit becomes the diver's version** (my call on the board, not changed by the owner): an edit of the
  diver's own place that reaches the server after the place went public is filed as a suggestion, as #54 does,
  **and** becomes their version waiting for approval, instead of vanishing from their phone.
- **Server.** One private synced table, its rules, the push and pull carrying it, and the review functions
  updating it. All of it ships as an *Applying #55* section.
- **Tests.** Jest for the app, the parity checks and the fake sync server; the SQL proven on a throwaway
  Postgres (`supabase/tests/`); the iPhone simulator, dark and light, English and Czech.
- **DESIGN.md** updated in the same PR (§0.6, §4.1, §5, §6, §7, §8, §9, §10).

## Non-goals

- **Any message about how a suggestion ended** (#54's rule): the line changes, or goes.
- **A version of a place that is still the diver's own** (in review, only theirs, not added). They change the
  place itself under *Edit* (#54); a version exists only for a public place.
- **Sharing a version with a buddy**, or seeing anyone else's.
- **Withdrawing a suggestion from the phone.** A field waiting for approval offers *Public version* only, as
  the issue says; the open suggestion stays in the admin's queue whatever the diver does next.
- **The server's search** (`search_sites`, `search_centers`, `similar_sites`) reading versions. It answers
  with public places; what the phone then draws from its own catalogue is overlaid like any other read.
- **Versions of researched detail** (#93's history, highlights, hazards, sources). They are not the place's
  columns and not suggestible fields; a note can still talk about them.
- **A list of everything the diver changed**, or tools to reset many fields or places at once.

## Anti-goals

- **A diver's private value never reaches anyone else.** Not through a push of the place itself, not through
  a pull, not in a suggestion unless the diver chose *Everyone* for that change. The version is its own private
  table, read only by its owner.
- **No screen reads the public row where the diver's version applies.** One module lays the version over the
  place (§4.1); a second reading of a place that forgets it is the defect DESIGN.md §4.1 exists to name.
- **The push never sends the diver's version as the place.** A place's own row is pushed as it is held;
  the overlay is for reading, never for writing.
- **A value we declined is never sent again unless the diver changes it** (strip 4 A).
- **A diver's sync must never fail because of a version.** A version naming a field the server does not take,
  or a place the server no longer has, is stored as far as it can be and answered, never refused.

## Approaches considered

The owner chose 1 A on 2026-12-09; the others are my calls.

1. **Where the diver's version is laid over the place.**
   - **A (chosen by the owner):** **at the read.** A private table holds the diver's values; one pure function
     lays them over a place, and the catalogue's read functions and the hooks that read places call it. Every
     screen downstream reads the diver's version without changing. Cost: each of those hooks reads two tables.
   - **B:** in the SQL of the catalogue's queries — a join and a `CASE` per column. One query, but some twenty
     expressions per table, the JSON columns decoded by hand, and `useLiveQuery`, which watches one plain table
     today, taught to watch two. Rejected.
   - **C:** written into the phone's own copy of the place, the public values kept aside. Every reader for free,
     but every pull would overwrite it, and a dirty flag on the place would push the diver's private values to
     everyone. Rejected.
2. **What identifies a version.**
   - **A (chosen):** **the place's own id**, as a dive's profile is keyed by its dive (`dive_samples`, §6). A
     diver has at most one version of a place, the phone holds one diver's data, and a "does this place have a
     version" read is a primary-key lookup. On the server two divers' versions of one place share that id, so
     the table is keyed by owner **and** id, and its upserts conflict on `(user_id, id)` — the one table that
     does (§10).
   - **B:** a fresh UUIDv7 per version, with a unique `(user_id, place_id)`. Two phones of one diver that each
     make a version of the same place offline would push two rows, and the second push would fail on the unique
     key, or need a merge that §7 does not have. Rejected.
3. **Where "waiting for approval" is known.**
   - **A (chosen):** **on the version row, as the server's word**, `waiting` = `{ field: suggestion id }`. The
     server writes it when it files a suggestion, clears a field's mark when the diver pushes a different value
     for it, and clears the marks of a suggestion it applies or declines. **The phone never writes it**: it
     reads a field as waiting when the row marks it **or** a suggestion still queued on the phone for that place
     proposes it (#54's `queued_suggestions`), so the line says *waiting* the moment the diver sends, signal or
     not, and stays right until the pull brings the server's marks.
   - **B:** the phone pulls the diver's own suggestions and works the state out. A second pulled table with
     its own paging, for one word per field. Rejected.
4. **Where a matching value folds away.**
   - **A (chosen):** **on the server, whenever a public place changes**: a trigger on `dive_sites` and
     `dive_centers` drops from every version of that place the fields that now equal the public value. It covers
     an applied suggestion, an applied late edit, the catalogue import and a change made by hand in Studio, for
     the diver who suggested and for anyone else who held the same value.
   - **B:** only in `apply_place_edit`, for the diver who suggested. Misses every other way a place changes.
     Rejected.
   - The phone also treats a value equal to the public one as matching when it reads (it says nothing about
     that field), so the moment between the place's pull and the version's pull shows nothing wrong.

## The phone

### Local data

- **`place_versions`** in SQLite (Drizzle migration 0020; 0019 is #115's), column for column with the server less `user_id`, plus
  the `dirty` flag: `id` (the place's id, primary key), `kind`, `fields` and `waiting` (JSON objects, text on
  the device), the three stamps. `fields` and `waiting` need a JSON-object column type of their own, beside
  `jsonArray`, that reads a corrupt value as `{}`. A §7 synced table: written dirty, pushed, pulled, swept by
  *Start over* (it is the diver's, like their gear), erased by sign-out, adopted at a guest's first sign-in.
- **One repository writes it, `db/placeVersions.ts`**, under `db/dirty.ts`'s contract, modelled on
  `db/gearItems.ts`:
  - `saveOwnChanges(kind, placeId, changed, publicPlace)` — lays the changed fields over the version, drops
    every field that now equals the public value (`sameValue`, below), revives a tombstone or tombstones a
    version left empty, and leaves `waiting` alone;
  - `dropOwnField(kind, placeId, field)` — *Use the public version*: drops one field (the position as its
    pair), tombstoning an empty version;
  - the sync wrappers every synced table has (`pending…`, `clear…DirtyFlags`, `countPending…`,
    `applyPulled…`, `adopt…`, `tombstoneAll…`, `wipe…`).
  - **`waiting` is never written by the phone** (Approaches 3). The push carries the row as held and the
    server ignores the column; a pull or a push's answer replaces it.
- **The sync learns the table** as `gear_items` did (#58): `SYNCED_TABLES` after `gear_items`, and the
  hand-written lists in `cloud/localLogbook.ts` (erase, adopt) and `cloud/usePendingChanges.ts`. Not a guest
  catalogue table. **A guest's version adopted at sign-in replaces the account's version of the same place**
  on the server, because a push wins (§7) — the accepted cost of keying by the place, written into §10.

### One owner of the place as the diver sees it (`domain/ownVersion.ts`, §4.1)

- `overlaySite(site, version)` / `overlayCenter(center, version)` — the place with the diver's fields laid
  over it, **the same row type**, so every reader downstream is unchanged: the wire names map to the row's
  properties (`latitude` / `longitude` as the pair, `max_depth_m` to `maxDepthM`, …). A field the version
  holds that this build does not know is skipped.
- `fieldStates(publicPlace, version, queued)` — for each field the version holds and that differs from the
  public value: `yours`, or `waiting` when the row's `waiting` marks it or a suggestion still queued for this
  place proposes **the value the version now holds** (a diver who queued a suggestion and then changed the field
  again with *Only me* is no longer waiting on it — the server, filing that suggestion, will not mark it either). A field equal to the public value has no state (matching; Approaches 4).
- **"The same value" is one rule**: `domain/suggestion.ts`'s comparison (sets without order, text trimmed,
  `''` as null), exported as `sameValue` and used by `suggestionFields`, the overlay's states and the
  repository's fold — and tied to the server's `place_value_equal` by a parity test.

**Every read of a place for the diver goes through it** — in `db/catalogue.ts` and the hooks over it:

- the live hooks `useDiveSites`, `useDiveCenters`, `useDiveSite`, `useDiveCenter` and `usePlaceRow` read the
  diver's versions live as well (one more `useLiveQuery` on `place_versions`; `useLiveQuery` stays a reader of
  one table) and overlay the rows in a memo;
- the one-shot reads `getDiveSite`, `getDiveCenter`, `listDiveSites`, `listDiveCenters` read and overlay.

So the Map tab, the picker and its distances (`pointOf`), the Sites and Centres directories and their search
(`browseCatalogue`), the duplicate check (`findSiteTwins`), a new dive's name snapshot (the picker's
`row.name`, `getDiveSite`'s defaults), the dive detail's map card, Stats' region counts and the place pages all
read the diver's version, as the issue lists, without a change of their own.

**What reads the place as held, on purpose:** the push (`pending…` — never the overlay, anti-goal), the
pull and the supplements that write server rows (`useCatalogueSupplement`, which land on the place row and
never touch a version — the reason for Approaches 1 A), the export's own catalogue rows, merge targets, and
`usePlaceVersion` (below), which needs the public values. A census test holds every other import of the raw row
queries out of `src/screens`, `src/components` and `src/domain` (my call: the witness §4.1 asks for).

**One consequence, my call:** a dive that pairs with a place **by name** (`catalogueDives.ts`' second tier, for
a dive without a place id) pairs by the name the diver sees. After a rename of their own, such a dive written
under the public name no longer pairs by name. Every dive the form saves since #19 carries the place's id, so
this touches only older or imported dives without one; written into §10.

### The Suggest page (strips 1, 2, 4 and 6)

- **The gate** (`PlaceGate`): *Suggest* opens on a live public place for **a signed-in diver and a guest**
  (today a guest gets *not found*). The page opens on the place **as the diver sees it** (`usePlaceRow`,
  overlaid), copied once, as today.
- **Signed in**: the chips ***Everyone*** · ***Only me*** at the foot (`OptionChips`, the create page's
  look) under ***Who sees your changes***, *Everyone* chosen to begin with, and the line under them
  (`sharingLine` grows a `suggest` mode, or a sibling — the builder's choice). *Only me* takes away the
  *Note* block and the Description's *everyone can read it*, and the button reads ***Save for me***.
- **A guest**: no chips, no *Note*, no *everyone can read it*; the head line is the guest's sentence; the
  button is *Save for me*.
- **The head line** under the title becomes *What you change shows for you at once.* (the guest's own
  sentence for a guest).
- **Under a field**: *was …* when the diver changed it in this visit (#54); otherwise, for a field that is
  theirs, its state — *yours*, *yours · waiting for approval* (*your position* under the pinned row) — in the
  same place and style (`suggestionWas`). The form has no *Public version*; that is the page's.
- **The button** is quiet until a field changed — or, with *Everyone*, a note is written (#54's rule).
- **Saving**: `saveOwnChanges` with the changed fields, whatever the choice. With *Everyone*, also
  `queueSuggestion` (#54) with **only the changed fields whose new value differs from the public one** — a
  field set back to the public value suggests nothing — and the note (strip 4 A: only what changed in this
  visit). The page closes, and `markSuggestionSent` learns which of the two happened, so the page says
  *Suggestion sent* when a suggestion was queued and *Saved for you* when none was (an *Everyone* save that
  only set fields back to public and wrote no note).
- **`PlaceTopWord`**: a guest's *Suggest a correction* opens the page, as a diver's does; #54's guest sheet
  for it goes (`suggest.guestSheet`), and *Share with the community*'s guest sheet stays.

### The place's page (strips 3 and 5)

- `DiveSiteScreen` and `DiveCenterScreen` already read the overlaid rows (their hooks). They add
  `usePlaceVersion(kind, id)` — the version, the place as held (`pickable`, by id) and `fieldStates` — for the
  lines.
- **A line under each field that is the diver's**, where the field is drawn (`OwnVersionLine`, new): its
  state in mono 11.5 muted, and at the end ***Public version*** with a disclosure chevron — §0.6 spends the
  chevron on exactly this, disclosure in place. The line is a 22 pt row made a 48 pt target by slop, as the
  region line is (#93). Where it stands:
  - the name: under the name, in the head;
  - the country: under the region line, labelled *Country · yours* (the region line draws it);
  - the description: under the paragraph;
  - the position: under *Show on map* (*your position*);
  - a site's types, water body and ways in: under the tiles, one line per field, labelled with the field's
    name (*Entry · yours*);
  - every fact row (`FactRow` on both pages, and the centre's `LinkRow`s): inside the row, under its value —
    the centre's `FactRow` and `LinkRow` grow the slot the site's `FactRow` has (`under`).
  - **A field the diver emptied for themselves** (the form clears anything but the name and the position, #54)
    keeps its line where the field stood, named as under the tiles (*Description · yours*), though the page
    draws nothing else for it — so the diver sees it and can take the public version back (strip 3b's last
    frame; my call).
  - A field the page does not draw for another reason (a wreck's name while *Wreck* is not a type, salinity for
    the ocean) has no line.
- **Opened**, the line shows *public {value}* — the value as the page itself would draw it, `—` when the
  public place has none — set in from a 1.5 `border` rule (strip 3), and, when the field is **yours** (not
  waiting), ***Use the public version***, the outlined button (`outlinedAction`) 44 tall, full column width.
  The position opened adds how far the public pin is from the diver's (`formatDistance`).
- **Research beside a field that is the diver's** (strip 3b, the owner's pick **A**, 2026-12-09). #93's
  marks describe the public value: the source numbers after the description, a *sources give …* line under a
  disputed figure, the sources' wording under *Suitable for*, and the section's *Sources* line (`fieldSources`,
  `variantsFor`, `source_level`). **A field that is the diver's shows none of research's marks** — no source
  numbers (they would credit web pages with the diver's words), no *sources give …*, no sources' wording — and
  its sources leave the section's *Sources* line; they come back when the field is public again, and *Public
  version* opens the value they belong to. Rejected: B, keeping *sources give …* above the own-version line.
  One reader decides which marks a field may carry — `domain/sitePage.ts`, which already owns
  `ROW_FIELDS` and the shown sources — told which fields are the diver's.
- **Use the public version** writes at once (`dropOwnField`), with no question; the line goes and the field
  reads the public value.
- **Back from the Suggest page**, the sent block (#54's `SuggestionSentLine`, outlined) says *Suggestion sent.
  Thank you — you see your change now, everyone else once we accept it.* or *Saved for you. Everyone else
  still sees the site as it was.*; the lines already show.
- **Nothing elsewhere** marks a place that is partly the diver's: lists, the picker and the map read the
  version and say nothing about it (my call on the board).

### Tokens

New style keys, every value from the board; no colour token: `ownVersionLine` (row, 22 tall, the column's
inset, 10 under), `ownVersionState` (mono 11.5 on 16, muted), `ownVersionControl` (mono 11.5, ink, 6 to the
chevron), `ownVersionPublic` (mono 11.5 on 16, ink, 12 in from a 1.5 `border` rule), `ownVersionUse` (8
above; the outlined button's own keys). The builder may fold one into an existing key where the values match.

## Words

The board's strip 7, as approved. *We* is Ponor, as in #54. Reused as they are: *Suggest a correction*,
*Everyone*, *Only me*, *Send suggestion*, *Note*, *was …*, the form's field words, *Cancel*.

| Where | English | Czech |
|---|---|---|
| Suggest page head (replaces #54's `suggest_head`) | What you change shows for you at once. | Co změníte, uvidíte hned. |
| The chips' label | Who sees your changes | Kdo uvidí vaše změny |
| Everyone | Others see them once we accept them. Only what you change is sent, with your note. | Ostatní je uvidí, až je přijmeme. Odešle se jen to, co změníte, a vaše poznámka. |
| Only me | Only you see them. Nothing is sent, and the site stays as it is for everyone else. | Uvidíte je jen vy. Nic se neodešle a ostatním lokalita zůstane, jak je. |
| Only me's button | Save for me | Uložit pro sebe |
| Only me, nothing changed | Change something to save it. | Něco změňte, ať je co uložit. |
| Field state | yours · yours · waiting for approval | vaše verze · vaše verze · čeká na schválení |
| Position | your position · your position · waiting for approval | vaše poloha · vaše poloha · čeká na schválení |
| Under tiles | {Field} · yours | {Field} · vaše verze |
| The disclosure | Public version | Veřejná verze |
| Opened | public {value} | veřejně {value} |
| Position opened | public {lat, lon} · {distance} away | veřejně {lat, lon} · {distance} odtud |
| Overwritten | Use the public version | Použít veřejnou verzi |
| Sent · Everyone (replaces #54's `sent`) | Suggestion sent. Thank you — you see your change now, everyone else once we accept it. | Návrh odeslán. Děkujeme — změnu vidíte hned, ostatní ji uvidí, až ji přijmeme. |
| Saved · Only me | Saved for you. Everyone else still sees the site as it was. | Uloženo pro vás. Ostatní lokalitu vidí dál tak, jak byla. |
| A guest's form head | Only you see your changes, on this phone. Sign in to suggest them to everyone. | Změny uvidíte jen vy, v tomto telefonu. Navrhnout je všem můžete po přihlášení. |

**A centre's sentences change the noun** where a sentence names the place (*the centre stays as it is*,
*the centre as it was*; *ostatním centrum zůstane, jak je*, *centrum vidí dál tak, jak bylo*) — my call, as
#54's words do. The distance is `formatDistance`'s (format/display.ts), as the create page's near-matches word
it (*120 m away*, *120 m odtud*).

## The server

### The table (new file 11, `supabase/migrations/20260902091000_place_versions.sql`)

`public.place_versions` — **private**, one row per diver per place they hold a version of:

| Column | Type | What it is |
|---|---|---|
| `id` | `uuid not null` | **The place's own id** (a site's or a centre's), no default (Approaches 2). |
| `user_id` | `uuid not null references auth.users on delete cascade` | The diver. The account's deletion takes their versions (§5). |
| `kind` | `text not null` | `site` or `center` — the phone's word (`PlaceKind`). The server's review functions say `centre`; this file translates where it calls them (my call: the row speaks the phone's language, as every synced row does). |
| `fields` | `jsonb not null default '{}'` | The diver's values, **only the fields that are theirs**, keyed by the push's names: `suggestible_fields(kind)`'s keys, the position as the `latitude` / `longitude` pair. |
| `waiting` | `jsonb not null default '{}'` | `{ field: suggestion id }` — which of those fields wait on a suggestion the diver sent, and which one. **The server's word** (Approaches 3). |
| `created_at`, `updated_at`, `deleted_at` | `timestamptz` | §7's stamps. A version with no field left is a tombstone, and revived by the same id when the diver makes another. |

- **Primary key `(user_id, id)`**, and the `(user_id, updated_at)` index every private table has. An index on
  `(id)` for the fold trigger below. No foreign key to the place: a version names a site or a centre, and a
  version of a place the server does not hold is harmless (nothing reads it) — my call.
- **RLS** as `gear_items` (file 3's pattern, here in file 11): on, everything revoked from `anon` and
  `authenticated`, then `select, insert, update` to `authenticated`, three policies on
  `user_id = (select auth.uid())`, no delete.
- **No text caps.** Like every private table (file 8 caps only the two community tables). A value goes public
  only through a suggestion, and `apply_place_edit` writes it onto the place, where file 8 cuts it.

### The push and the pull (file 4)

- **`push_changes`** learns the table (the known-tables list, and a block after `gear_items`). The block is
  `gear_items`' with four differences:
  - the held row is joined on `user_id = v_uid and id = pushed id`, and the upsert conflicts on `(user_id, id)`;
  - **`fields` keeps only the keys `suggestible_fields(kind)` allows**, and an unknown `kind` stores nothing —
    a newer client's field is dropped, never refused, so a version cannot fail a diver's push (anti-goal; my call);
  - **`waiting` is never taken from the push.** It is the held row's, less every field whose pushed value differs
    from the held one: a diver who changes a field after suggesting it is no longer waiting on that suggestion
    (Approaches 3). A new row starts with `{}`;
  - a version of a place the caller cannot see is still stored: it is theirs, and it reads nothing.
- **`pull_changes`** pages it after `gear_items` (the table order array), `user_id = v_uid`, by
  `(updated_at, id)` as every private table is — the ids are unique within one diver, which is all the paging
  needs.
- **The window after the paste** (my call, #54's precedent, §10): Drizzle migration 0020 does not reset the pull's
  watermark. A version the server makes while the diver is still on an older build — only `file_late_edit` does
  that — is pulled and dropped by that build, and reaches the phone after its update when the version next
  changes: at the latest when the admin applies or declines the late edit, which stamps it. A full pull of the
  catalogue on every phone (#91's and #93's way) costs far more than that window.
- **Older builds** never push it (they do not know it), and ignore it in a pull (`readChangeSet` drops a table
  it does not name, §7), so the paste can go up while they are in use. **The other way round fails**: a build
  with #55 pushes a table an unpasted server does not know, and `push_changes` refuses the whole push (42P01).
  So the paste goes up **before** a build with #55 is installed (*After the merge*), as #54's did.

### Suggestions mark the diver's version (file 6)

`suggest_site_edit` / `suggest_center_edit`, after filing, mark the caller's version: each field the suggestion
proposes whose value **equals the caller's version's value** for it gets `waiting[field] = the suggestion's id`,
and the row's `updated_at` is stamped. No version, or a field the version does not hold → nothing is marked
(a build before #55, or a suggestion of a value the diver later changed). The sync sends the queue after its
push (#54), so in one cycle the version reaches the server before the suggestion that marks it.

"Equal" is one rule, written once on the server as `public.place_value_equal(p_field text, a jsonb, b jsonb)` —
the field says whether a list is a set (compared without order) or ordered (`alt_names`), text trimmed with
`''` as null — the server twin of `domain/suggestion.ts`'s comparison (`SETS`,
`plain`), tied by a parity test as `suggestible_fields` is (my call).

### The review functions update the version (file 10)

- **`apply_place_edit`** and **`reject_place_edit`** read the suggestion's `suggested_by` (they do not today)
  and, when there is one, remove from that diver's version every `waiting` mark carrying this suggestion's id,
  stamping `updated_at`. Applying then writes the place, and the fold below does the rest.
- **`file_late_edit`** (called by `push_changes` for a late edit, #54) also writes the late fields into the
  caller's version — creating it, or reviving its tombstone — and marks each `waiting` with the late edit's
  id, which it now keeps (`insert … returning id`). The push's answer takes the edit off the place on the phone
  (the held row comes back), and the pull brings the version: the diver sees their edit, waiting for approval
  (Goals; my call on the board).
- **`merge_place`** moves the versions of the merged place to its survivor: for each diver, the survivor's
  version gains every field it does not already hold, with no `waiting` marks (a merged place's suggestions
  stay where they are, #54); the merged place's version becomes a tombstone. The survivor's id is the new
  version's id. My call: a diver's own pin must not vanish because the admin merged a duplicate.
- **After a merge** (found in the PR's review): a version a phone pushes for a place merged away, saved before
  the merge reached it, is laid over the diver's version of the survivor — each field it holds replacing the
  survivor's, the position as the pair, the others kept, a mark kept only where the value is unchanged — and the
  merged place's row stays a tombstone (file 11's `move_late_versions`, called by the push; the answer is read
  again). A late edit of the diver's own place merged away writes its version at the survivor too
  (`version_home`), and closing the edit clears the marks there.
- **A suggestion deleted rather than closed** — by `erase_place`, by the catalogue reset, or by hand in Studio —
  takes its marks with it: an `after delete` trigger on `site_edits` and `center_edits` removes from the
  suggester's version every `waiting` mark carrying the deleted id (my call; otherwise the field would read
  *waiting* for ever, and a waiting field offers no *Use the public version*).
- **The catalogue reset** (`scripts/catalogue/reset.mjs`, `applyReset`) already clears the test state on imported
  places, their suggestions among them (§5). It also tombstones every version of an imported place, stamping
  `updated_at` so the phones learn it (my call: a version is the same kind of test state as a suggestion, and the
  reset runs only on a project marked as a test project, before the release). A test case in the import's DB
  tests (`scripts/catalogue/db.test.mjs`, beside `applyReset`'s own) covers it. The import and the reset stamp the versions
  the run wrote — the trigger's fold and the reset's tombstones — again at the end with the places, since the
  fold stamps with the transaction's start (found in the PR's review).
- `approve_place`, `reject_place`, `erase_place`: nothing more. A version exists only for a public place, and
  `erase_place` only ever erases places that were never public.

### Folding a matching value (file 11)

An `after update` trigger on `dive_sites` and on `dive_centers` (`for each row`, only when a suggestible column
or the position changed): for every live version of that place, drop each field whose value now equals the
place's (`place_value_equal`, the place rendered by `sync_site` so the keys match), and its `waiting` mark;
stamp `updated_at` when anything was dropped; a version left with no field becomes a tombstone. It runs as the
owner (`security definer`), since the row it changes is another diver's. It covers an applied suggestion, an
applied late edit, the catalogue import and its reset, and a change made by hand in Studio (Approaches 4).
The import changes thousands of places in one run, and the trigger's cost on a place nobody holds a version of
is one index probe on `place_versions (id)`.

### Account deletion and the FK list

`place_versions.user_id` cascades. `delete_account` needs no change. `schemaParity.test.ts`'s
`ACCOUNT_DELETION` gains the column (its test requires every `references auth.users` to be listed), and file 6's
FK comment block, already two entries stale (`center_edits.suggested_by`, `contributors.user_id`), is corrected
with it (my call — a comment the test does not read).

### `supabase/README.md`

- **Applying #55**: file 11 whole, then files 4, 6 and 10 whole (their functions are `create or replace`), in
  one `begin … commit`, safe to paste twice, with check queries. The same shape as *Applying #58*.
- **The *Applied* log** gains the runs that went up since its last entry — #93's (2026-12-06, the paste and the
  import) and #54's (2026-12-07) — as the owner reports them before the PR: *Applied* is a log of runs
  that happened, never a claim about what is on the project.
- `supabase/tests/run.sh` matches `### Applying #54` by name; it learns to take the section's number, and the
  upgrade path pastes *Applying #55* over main's files. `supabase/tests/review.sql`'s helpers are reused by a
  new `own_versions.sql`.

## The fake sync server and tests

- **`src/testing/fakeSyncServer.ts`** learns the table: its owner column, its place in the pull order, the
  account deletion's cascade, a `'{}'` default (`blank()` knows only `'[]'` today), and **the key
  `(user_id, id)` for this table alone** (it stores rows by `id` today). It files suggestions' `waiting` marks
  and drops a changed field's mark on a push, as the server does, so the app's tests meet the server's rules.
- **Parity tests** each get one deliberate exception, named for this table: `schemaParity` (a `jsonb` object
  column that is not a set; `user_id`; the FK list), `syncRpcParity` (the held join and the conflict on
  `(user_id, id)`; an id that is not the row's own UUIDv7), and a new tie between `sameValue` and
  `place_value_equal`, and between the suggestible field list and what a version may hold.
- **Jest**: the overlay and `fieldStates` (pure); the repository's writes and fold under `dirty.ts`'s
  contract (its census lists — `dirty.test.ts`' write paths — grow by the new ones); every hook and one-shot read
  overlaid, and the census that no screen reads the raw row; the Suggest page in its three forms (signed in
  *Everyone*, *Only me*, a guest), what it saves and queues; the place page's lines, disclosure and *Use the
  public version*, on both pages; the sync wrappers and the hand-written lists (`localLogbook`,
  `usePendingChanges`, `wipe`, `batches`, the sync test's table counts); the export (`EXPORT_VERSION` moves).
- **SQL** on the throwaway Postgres (`supabase/tests/`): a new `own_versions.sql` — RLS (a diver reads and
  writes only their own; two divers' versions of one place coexist), the push (unknown fields dropped,
  `waiting` kept and cleared per changed field, a version of an unseen place stored), the pull's paging,
  suggestion marks, apply and reject clearing them, the fold trigger on apply, on the import's update and on a
  hand edit, the late edit becoming a version, the merge moving one, account deletion; fresh and upgrade paths.
- **The simulator**, dark and light, English and Czech: a guest's whole flow (form, page lines, disclosure,
  *Use the public version*) on any build; **signed-in flows only after the paste** — a build with #55 cannot
  sync against the project before it (above), so they are checked on the TestFlight build after the paste, as
  #54's signed-in screens were.

## DESIGN.md

- **§0.6**: the Suggest page's chips, lines and guest form (replacing #54's guest sheet for *Suggest*); the
  place page's own-version lines and disclosure; the sent block's two sentences.
- **§4.1**: `domain/ownVersion.ts` (the place as the diver sees it, and the one "same value"), and
  `db/placeVersions.ts` (every write to a version).
- **§5**: the precision promise back — *a diver who disagrees with a pin keeps their own*; the version's
  privacy; the review functions and the late edit updating it; the fold.
- **§6**: `place_versions` on both sides, and the local line.
- **§7**: one more synced table; the cost sentence's count of upserts moves (seven to eight); the key
  `(user_id, id)` as the one exception to `on conflict (id)`; a guest's adopted version replacing the account's.
- **§8**: the export carries the versions.
- **§9**: #55 done.
- **§10**: every *my call* above — the place's id as the key; `waiting` as the server's word, and a deleted
  suggestion taking its marks; the fold on any change of a public place; the late edit as a version; the merge
  moving a version; the reset tombstoning versions on imported places; research's marks beside the diver's
  field (strip 3b A); an emptied field keeping its line; name-tier pairing by the diver's name; the
  window after the paste; #115 first; a guest's form replacing #54's guest sheet (bending strip 6 B of #54 for
  *Suggest* only).

## Order of work, and collisions

- Server first (file 11, then files 4, 6, 10, the README, the SQL tests, the reset's `applyReset`), then the
  phone's table, owner and reads, then the Suggest page and the place page, then the export and DESIGN.md.
- **#115 merges first** (another session is on it: whose logbook the phone keeps). Today a second account that
  signs in on a phone still holding the first account's logbook re-flags every row and pushes it. Every other
  private table is keyed by `id` alone, so the server's RLS refuses the first account's rows; a version is keyed
  by `(user_id, id)`, so the second account's push would store the first account's versions **as its own** — a
  private value reaching someone else (anti-goal). #115's decided fix (never push for an account that is not the
  logbook's stored owner) closes it. So this PR is rebased on #115 and merges after it; if #115 is not merged when
  this PR is ready, it waits (my call; the alternative is a guard of its own in this PR, duplicating #115's rule).
  `cloud/localLogbook.ts` is touched by both. DESIGN.md §10, `src/theme/styles.ts` and the i18n files collide with
  any parallel session; rebase on `main` before the PR.

## Left to the builder

- Component and hook names (`OwnVersionLine`, `usePlaceVersion`), and whether `sharingLine` grows a mode or
  the Suggest page gets a sibling function.
- How the census of raw row reads is written.
- The fake server's shape for a composite key.
- Whether the fold trigger compares through `sync_site` or column by column, so long as the keys are the push's.
- A screen reader's reading of a line and its disclosure (announce the state with the field; the control as a
  button that expands).

## After the merge

1. The owner pastes ***Applying #55*** — **before installing any build made from the merge**.
2. A TestFlight build; the signed-in checks on it: *Everyone* and *Only me*, a suggestion waiting, applied in
   Studio (folds), declined in Studio (stays *yours*), *Use the public version*, the late edit.
3. Board `b55` moves from *Work in progress* to page B beside #54's board (the Suggest page lives there), the
   overview's card drops *#55*, and #22's checklist ticks #55.
4. The worktree, the branch and any throwaway container are removed.

# Unfinished dives — design (issue #40)

The owner approved this on 2026-12-01 on the design canvas *Dive app design system*, page *Work in progress*,
board *Unfinished dives*, strips 1–4, picking **A2** (the tag on `surface`) for the list after two rounds.
Issue #40's body records the same decisions for the public tracker. This file adds what a builder needs beyond them.

## Intent

Issue #40 began as *planned dives*: a dive written before diving, kept apart as a plan, and completed after.
Talking it through, the owner named the two moments a diver actually writes a dive early:

1. **After the dive, before the details are known.** The numbers from a rented computer and the pressures go
   in before they are forgotten; nobody knows the site's name yet. The rest is filled in at home.
2. **Before the dive.** The site is known and the dive has not happened. The site and a start pressure go in;
   depth, end pressure and the rest come after.

Both are an ordinary dive with gaps. Neither needs a status the diver chooses, switches or completes. So
**planned dives go**, and the app instead **notices a dive that is missing its basics** — marks it on the
list and on its page, and offers a short page that asks for exactly what is missing.

The owner also asked that the feature **stand aside**: most divers fill a dive in one go and must never see
any of this.

## Goals

- A dive missing a basic the diver usually fills, dated within the last 30 days or ahead, carries a tag on its
  list row and a *Fill in what's missing* card on its page.
- *Fill in* asks for the missing basics, then for the other fields this diver usually fills that this dive
  leaves empty, and saves.
- No screen offers, shows or filters on a planned status any more. A stored `planned` row reads as an
  ordinary dive everywhere.
- The form header loses its *Logged / Planned* chip.

## Non-goals

- A way to dismiss the mark ("I don't know the end pressure"). It stops asking after 30 days.
- Settings for which fields count. The rule learns from the logbook.
- Any change to the server, the sync protocol or the stored shape of a dive.
- Notifications or reminders outside the app.
- Gas or decompression planning. ("Plan a dive" in diving often means that, which is one reason the word went.)

## Anti-goals

- **A diver who fills everything sees anything new.** A complete dive has no tag, no card, no extra control.
- **The mark nags.** A diver who never records pressures is never asked for them; copying an old paper logbook
  does not light up the list.
- **The mark borrows a hue.** §0.1: colour is depth. The tag is ink on `surface`; the pencil is ink.
- **Typing on *Fill in* makes rows disappear under the thumb.** The page decides what it asks when it opens.

## Owner's calls (2026-12-01)

- **Planned dives go entirely** — no plan status, no menu on "+", no draft page. ("A co se prostě na plánované
  ponory jako takové vykašlat…" → "Ano, jdeme".) Before that he had picked *draft* over *plan* as the word,
  and asked for a split "+"; both were overtaken.
- **The rule** as proposed: basics = site, max depth, duration, start and end pressure; missing only if usually
  filled (≥ half of the last 10 dives); only within 30 days back (or ahead). Amended after the builder check:
  **site and max depth are always asked**; the habit test covers duration and pressures only.
- **The cost is accepted:** a dive written before diving is numbered and counted in Stats at once; if the dive
  does not happen, the diver deletes it.
- **List: A2.** The plain ink line (round 1, A) and today's outlined *Fill in* pill (B) were both "málo
  výrazné"; of three strengths with an icon he picked the `surface` tag over the bare line (A1) and the
  inverted tag (A3, which would have bent §0.6's invert rule).
- **The rest of the board** (detail card, *Fill in* page, form head) approved with the pick.

## Approaches considered (the *Fill in* page)

1. **A mode of `DiveFormScreen`** (`mode="fill"`, route `/dive/[id]/fill`). Chosen. The page is the same form —
   the same `react-hook-form` state, the same rows, validation, `toDivePatch` save and return-key walk (§0.6) —
   rendering only the fields it was opened to ask for, under its two cluster labels. *Open the full form*
   flips the same form to render every field, so nothing typed is lost and no second save path exists (§4.1:
   one owner per rule).
2. **A separate `FillDiveScreen`** composing the form's field components with its own small form. Smaller
   file, but a second load/diff/validate/save path to keep in step with the form's — the kind of copy §4.1
   exists to prevent. Rejected.
3. **The full form, scrolled to the first empty basic and highlighting the rest.** No new page, but the diver
   still faces seven groups — the complaint the issue started from. Rejected on the board.

## Approaches considered (where the rule lives)

1. **One pure module, `src/domain/unfinished.ts`**, owning the basics, "usually fills", the window and the
   words' keys; every screen asks it. Chosen (§4.1).
2. A stored flag or column. Rejected: it would change the data shape, need a migration and a server change,
   and go stale whenever the rule's inputs (other dives, today's date) change. The rule is computed, never
   stored — like dive numbers.

## The rule

Inputs: the dive being judged, the logbook's live dives in `useDives()`'s one order, and today's local date.

- **The basics**, in this order: `site`, `maxDepth`, `duration`, `startPressure`, `endPressure`.
  - `site` is missing when the dive has neither a `siteId` nor a non-blank `siteName` (a name without a paired
    id is a site — it was typed or came from another device).
  - `maxDepth` / `duration`: `maxDepthM` / `durationMin` is `null`.
  - `startPressure` / `endPressure`: a **back-gas** cylinder's `startBar` / `endBar` is `null` (`isBackGas`,
    `domain/cylinders.ts`). A sidemount pair is two back-gas cylinders: the pressure is missing when **any** of
    them lacks it, and filled (for "usually fills") only when all of them have it — so a diver who records one
    side only is never asked. A twinset is one entry. A dive with no back gas at all counts both as missing.
    *(Builder check Q3; my call.)*
- **The window:** the dive's `date` is no earlier than today minus 30 days (local calendar dates, inclusive).
  Dates ahead of today are inside. Outside the window nothing is missing — site and max depth included (owner,
  2026-12-01: an imported dive-computer history would otherwise mark every old dive at once).
- **Usually fills:** the reference set is the **10 most recent dives dated on or before today, other than the
  dive being judged**, in the logbook's order (`compareDiveOrder`, newest first). A field is usual when it is
  filled on at least half of them (`filled * 2 >= n`). With an empty reference set (the diver's first dive),
  every basic counts. Future-dated dives stay out of the reference set because a dive written ahead is mostly
  empty and would teach the rule that nothing is usual.
- **Site and max depth are always asked** (owner, 2026-12-01: a log without where and how deep is
  close to worthless). The "usually fills" test applies only to **duration and the two pressures**. This also
  closes the hole the builder check found: with site under the habit test, seven site-less dives in a row
  on a trip would have stopped being "usual" and every mark on the trip would have vanished before the diver
  got home. For duration and pressures that adaptation is wanted — a diver who stops recording them should
  stop being asked.
- **Missing** = the basics, in order, that are empty on the dive and inside the window — site and max depth
  always, duration and pressures only when usual.
- **Usual extras** (for *Fill in*'s second cluster): the same test over the fresh-every-dive fields of §2.1
  that are not basics — `timeIn`, `avgDepthM`, `waterTempC`, `airTempC`, `visibility`, `visibilityM`,
  `weather`, `waves`, `current`, `surge`, `weightsFeel`, `rating`, `title`, `notes` — in `FORM_FIELD_ORDER`.
  Not asked: carried fields (they are already filled or deliberately cleared), `features` (preset from the
  site, #63). *(Builder's call where a field's "filled" needs a definition: a blank string is empty.)*

The module exports what the screens need, for example `missingBasics(dive, dives, today)` and
`usualExtras(dive, dives, today)`; a screen that judges many dives (the list) computes the shared parts once.

## Screens

### Dives list (strip 1)

- `splitPlanned` and the *Up next* section go. Every dive sits in its trip by date, numbered.
- `DiveRow` gains the **missing tag** (as a prop, since the rule needs the whole logbook; only the Dives list
  passes it — search, the map's sheet and the site and centre pages show rows without it; builder check Q4, my
  call) under its own lines when `missingBasics` is non-empty: the pencil at 14
  and the words in ink, mono 11.5 / 16 medium, on a `surface` label — padding 5 / 10 / 5 / 8, radius 6, 3 above.
  New tokens/styles: the tag's style, its label's style, and the pencil glyph as a drawn icon.
- The tag is **not a separate button**; the row opens the dive as now. The row's accessibility label gains the
  sentence (*Missing: site*).
- Words, short form, joined with `, `: en *site · depth · duration · start pressure · end pressure*, both
  pressures → *pressures*; cs *lokalita · hloubka · doba · počáteční tlak · konečný tlak*, both → *tlaky*.
  Sentence: *Missing: {{list}}* / *Chybí: {{list}}*.
- Nothing is added to the title line (§0.6: it is the Stats figures word for word).

### Dive detail (strip 2)

- With `missingBasics` non-empty, **one card under the hero, above *Show on map***, in `MapCard`'s grammar: the
  pencil at 22 in ink, *Fill in what's missing* / *Doplnit, co chybí*, and a muted mono line with the long
  words joined by ` · ` — en *site · max depth · duration · start pressure · end pressure*; cs *lokalita ·
  max. hloubka · doba · počáteční tlak · konečný tlak*. A tap opens *Fill in*. Accessible as a button whose
  label carries both lines.
- Gone: the *Complete dive* pill at the foot (`CompleteButton`), the *Status* row, and the ⋯ sheet's *Planned
  dive* header (it always names the dive by number now).
- A dive with no site keeps today's *Unnamed site* in the hero and has no map card; a dive with no depth has no
  depth figure (both as today).

### Fill in (strip 3)

- Route `/dive/[id]/fill`; `DiveFormScreen` with `mode="fill"`. Head: `‹ Cancel`, *Fill in dive #N* / *Doplnit
  ponor #N*, and a muted mono line identifying the dive (date · time in · centre · site or depth, as known).
- **The field list is computed once when the page opens** from `missingBasics` and `usualExtras`, and held for
  the page's life, so a row stays while it is being filled.
- Cluster *Missing* / *Chybí*: the missing basics as the form's own rows. The site is the form's site row and
  opens the picker. Pressures are the pressure row of each back-gas cylinder that lacks one (two for a sidemount
  pair); a start pressure already there stays visible beside the empty end.
- **Picking a site applies the form's own site rules** — #53's water body, salinity and single entry
  (`siteDefaultFills`) and #44's assumed cylinder size — exactly as the full form would, so the two pages never
  save different dives. Because those rows are not on the page, **each row a pick changed is added to the page
  under the site row**, wearing the caption the form gives it (*from this site*). Adding rows is allowed;
  removing them is not. *(Builder check Q2; my call.)*
- Cluster *You usually add* / *Obvykle vyplňujete*: the usual extras, as the form's own rows (chips, tiles,
  rating dots — whatever the form draws for that field). No cluster when the list is empty.
- *Save dive* / *Uložit ponor* saves through the form's own path and returns to the dive; a dive still missing
  something keeps its mark. *Open the full form* / *Otevřít celý formulář* (muted line: *every field of this
  dive* / *všechna pole tohoto ponoru*) switches the same form to the full layout in place.
- Opened for a dive with nothing to ask (a stale link): open the full form instead. *(Builder's call how.)*
- Carry-over never runs here (it is an edit of a stored dive).

### Dive form (strip 4)

- `StatusControl` and the chip go; the heading is *New dive* / *Edit dive* only. `form.headingNewPlan`,
  `headingEditPlan`, `savePlan`, `plannedDive` go.
- `navigation/editDiveLink.ts` loses `openAs` / `completeDiveHref` / `openAsStatus`; `editDiveHref` stays and
  gains a sibling for `/fill`.
- **Carry-over source:** today `carryOverSource` takes the first *logged* dive because a future-dated plan
  would sort first. It becomes **the newest dive dated on or before today** — so a dive written ahead for
  tomorrow does not become the source for today's.
- Every save writes `status: 'logged'`.

## Data and everything that filtered on status

- **`status` stays in SQLite and on the server**, because older builds still send it. The domain `Dive` type
  may drop it (the builder's call); either way every write is `'logged'` and **nothing reads it**. A row stored
  as `planned` — written by an older build, restored from a backup, or imported — is an ordinary dive.
- **No server change.** The server only stores and syncs the column.
- Every filter on `status === 'logged'` goes, so these now count every live dive: dive numbering
  (`diveNumber.ts`), Stats and the title line (`logbookStats.ts`), the map (`mapSites.ts`), the site and centre
  dive lists and counts (`catalogueDives.ts`, `siteDives.ts`, `centerDives.ts`), buddy suggestions
  (`suggest.ts`), recent setups (`setups.ts`), My gear's counts (`gear.ts`, `gearItems.ts` — the *· on N planned
  dives* lines and their keys go), and the CSV export's number cell.
- **Stats' currency** (time since the last dive) and anything else that means "dived" must ignore dates ahead
  of today, since a dive written ahead now counts as a dive. *(Builder: check each Stats figure for this.)*
- The CSV/JSON export keeps its `status` column for a stable format, writing `logged`; the importer ignores it.
- `stats.*` empty-state copy that explains plans is rewritten without them.

## DESIGN.md

- §2.4 *Prepare before, finish after* rewritten as *Unfinished dives*: the two cases, the rule, the tag, the
  card, *Fill in*.
- §2.1 (carry-over source), §3 (Dives: no *Up next*; dive detail), §0.6 (the title line's "planned dives are
  excluded", the *Up next* header paragraph, the ⋯ sheet's *Planned dive*, the form's chip sentence, the new
  tag and card), §6 (`status` kept, always `logged`), §9 as fits.
- §10: why plans went (the owner's two cases), what it supersedes (issue #40's first proposal; M1d's "a dive's
  status changes in exactly one place: the form's own Logged/Planned control"; the *Up next* decisions), and
  the A2 pick with what was rejected.

## Testing

- `unfinished.ts`: each basic; a site name without an id is a site; site and max depth asked with no habit at
  all (a trip of seven site-less dives keeps every mark); back gas only, and a sidemount pair missing one side's
  pressure; the 30-day edge (day 30 in, day 31 out, future in) for every basic; usual at exactly half; the empty
  reference set; future dives out of the reference set; the dive itself out of its own reference set; a diver
  who never fills pressures is never asked.
- Screens: the tag on a row and its absence on a complete, an old and an unusual-gap dive; the card and its
  words; *Fill in* shows only the computed rows, keeps them while typing, saves, and the full-form switch keeps
  typed values; the form has no chip; a stored `planned` row is numbered, counted, mapped and carries over.
- i18n: en and cs for every new key; the existing sweeps pass.
- Simulator: iPhone, dark and light, English and Czech, with invented dives covering both cases.

## Left to the builder

The exact module API, how `mode="fill"` threads through `DiveFormScreen`, the pencil's drawing data
(the board's pencil is a sketch to refine at 14 and 22), whether the domain type drops `status`, and the
redirect for a page with nothing to ask.

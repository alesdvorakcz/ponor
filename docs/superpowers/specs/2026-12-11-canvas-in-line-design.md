# #37 · The design canvas draws what was built on purpose

Status: approved by the owner, 2026-12-13. Approach picked by the owner: **A, redraw in place** (2026-12-11). His answers to the builder check are under *Settled with the owner*.

## Why

The design canvas (*Dive app design system*) is the visual target a session reads before it touches a screen. CLAUDE.md says to read the screen there first. Since 18 Nov every screen change has been designed as a board. Once settled, the board sits under its screen's strip on the group page.

The strip above the board is what a session reads first, and it still draws the designer's November version. So sessions and reviews keep raising decisions that are already settled. #35's review raised `± 4 m` and the centre's `used`.

After this work, the strip at the head of each screen shows that screen as it is built today, with the reasons written beside it. The boards below the strip remain the record of how each decision was reached.

## Goals

- **Redraw.** Every reference strip whose drawing shows a settled decision the wrong way is redrawn to show the screen as built on `main` when it is drawn. It is drawn in the canvas's look, not as a screenshot.
- **Note.** Each redrawn strip's note does three things:
  - says what the screen is now;
  - names the settled boards below it that hold the decisions;
  - ends with the line *Changed on purpose in #… (DESIGN.md §…)*. This is the format strips 06 and 12 already use.
- **Strips still drawn right.** They get one note line.
- **Post-v1 strips** get a *not v1* mark on the strip head and on their overview card.
- **Planned but unbuilt** things stay drawn, dashed, and marked with their issue.
- **False sentences** in board headers, page headers and the overview cards are corrected.
- **DESIGN.md and CLAUDE.md:**
  - DESIGN.md says the canvas is kept in line with deliberate departures, and CLAUDE.md's *The visual target* says it too.
  - §10's entry *"A chosen mark is lifted"* (2026-11-15) is marked as superseded by #84.

## Non-goals

- No new design decisions. Drawing the built screen is not a chance to restyle it.
- No app code changes.
- Wide layouts (page E, strips 15–17) are not redrawn, only marked *not v1*. The web's wide layout is #143.
- Board headers are not rewritten, except where a sentence is now false. The boards stay as the decision record.

## Anti-goals

- **The canvas turning into a photo album.** It stays the target, so a place where the app simply has not caught up yet stays visible as a gap. A map's background is the one exception: it is a simulator capture, as in #30, #39 and #113, because a map cannot be drawn by hand.
- **Drawing something unbuilt as if it were built.** Equally, erasing a target only because the app lacks it.
- **A "changed on purpose" line with no recorded decision behind it.**

## Approaches

- **A · Redraw in place — picked.** Each stale strip becomes the built screen, drawn with the same kit as the boards. It shows one current picture per screen, which is the thing a session reads first. Costs the most drawing (about 50 frames).
- **B · Point instead of drawing.** The old frames would be dimmed, with a sign naming the boards that hold the built version, and only gaps no board covers would be redrawn. Cheap. But a screen like the dive detail is spread over six boards, and none of them shows it whole as built today, so "what does it look like now" would still have no picture.
- **C · Simulator screenshots.** Exact and quick, but they bring in everything the app has not yet caught up on, and the canvas stops being a target.

## The rule for each difference

When a strip and the build differ, each difference is sorted like this:

1. **Recorded as a decision** in DESIGN.md (§0.4, §0.6, §2, §3, §10) or in a settled board: redraw it as built and cite the decision.
2. **Not recorded, and the app lacks it:** it is a target and stays drawn.
   - Planned: draw it dashed and name its issue.
   - No issue: ask the owner. A deliberate drop gets a §10 entry in this PR and is redrawn without it. A thing still wanted gets an issue (asked before filing) and is drawn dashed.
3. **Not recorded, and the app does it differently:** ask the owner. Deliberate means a §10 entry in this PR and a redraw. A bug means proposing an issue, and the strip keeps the target.

## What gets redrawn

The audit of 2026-12-11 found all of this against canvas version `1796916119-69d7` and `main` at 3e90b9d. DESIGN.md line numbers are as of that commit.

| Page | Strip | Frames now | What changed on purpose (where recorded) |
|---|---|---|---|
| A | **03 Dive detail** | 4: dark, light, ⋯ sheet dark and light | See below |
| A | **04 New dive** | 2 | See below |
| B | **05 Site and centre autocomplete** | 4: site and centre, dark and light | See below |
| B | **06 Creating a site or centre** | 8 | See below |
| C | **09 Map** | 10 | See below |
| C | **10 Search** | 2 phone frames, plus the wide frames | See below |
| C | **12 Site and centre detail** | 4 tall | See below |
| D | **14 Dive with an imported profile** | as drawn | See below |
| G | **21 Settings, not signed in** | 2 | See below |
| Flows | **01, 02, 03, 05** | the steps listed | See below |

**03 Dive detail**
- The way out is ‹ Back (§10 L1374).
- Coordinates are decimal, and the clusters are §3's (L1379).
- Depth rows keep their band colour at 20 pt (L1377), and units stay in the value's ink (L1378).
- The ⋯ sheet holds *Delete dive*, plus *Add profile from a file* while the dive has no profile (L1380, §0.6 L325).
- Gas is #44's.
- Also built since the drawing: #6 tiles, #63 *On this dive*, #58 gear, #46 marks, #5 row marks.

**04 New dive**
- The return mark is grouped with the ring at the trailing edge (§0.6 L133).
- The focused row is 48 (L159).
- A cleared value reads *Not set · cleared* (§10 L1944).
- Brackish is gone (L1251).
- Site and Centre are rows with › (L1945).
- *Water & entry* uses tiles, and salinity follows the water body (#6, #53).

**05 Site and centre autocomplete**
- It becomes the page *Choose a site / Choose a centre* (#19; §0.6 L188–198, §10 L1396–1410).
- The groups are DIVED HERE / OTHER SITES / NEAR YOU · WITHIN 50 KM.
- The deepest dive is drawn in ink.
- A centre's row has no `used`.
- The Near line names where each place came from.
- #29: a focused field has no clear ring.

**06 Creating a site or centre**
- *Choose on map* is built (#30).
- The signed-in subtitle changed (§0.6 L202).
- *Who sees it* sits in the footer (#54).
- Empty values read *Not set* (§10 L1944).

**09 Map**
- One filter button and a sheet replace the chips (#113).
- Marks are monochrome and named (#84). A selected mark grows, gets a halo and an inverted name; it is not lifted.
- A catalogue mark opens its page, and your own dives open a sheet (§0.6 L149).
- The counts moved into the sheet.
- Coordinates are decimal.
- *Log a dive here* stays a target: it is drawn dashed where the built sheet or page would carry it, marked #157.

**10 Search**
- The phone field is docked at the bottom on the keyboard, and the way out is × (§0.6 L97).
- The results grouped into sites / dives / centres stay a target: drawn dashed, marked #165.
- The wide frames are marked *not v1*.

**12 Site and centre detail**
- The summary is your own count · deepest · water (§10 L1761).
- It shows the two latest dives and *All N dives here ›* (L1759).
- Contact rows carry ↗ (§0.6 L390).
- The top row holds Edit / Suggest a correction / ⋯ (#55, #57).
- It is reached from the map, not from a popover.
- Also built: the researched sections (#93).
- The "Dive site" kicker is dropped (owner, 2026-12-13).
- *Log a dive here* stays drawn dashed, marked #157. A centre's own figures and *Sites you dived from here* stay drawn dashed, marked #166.

**14 Dive with an imported profile**
- No `=` average depth and no "min 16" (L1379).
- *Imported from* carries no mark (L1375).
- The RMV trace and the scrub readout are drawn as built (§0.4 L67).
- The rest follows 03.

**21 Settings, not signed in**
- *Cylinder presets* is gone (#44).
- The card's button is 48 (§0.6 L301).
- Also built: #58 *My gear* and #5 row marks.

**Flows**
- **01:** steps 2–4 and 6 follow 04, 05, 06 and 03. Step 4 also loses "± 4 m" and the Note field and gets an ISO country code. Step 5, the buddy step, is marked *not v1*.
- **02:** step 1 is redrawn as built: a file comes in through Settings › Data import, or through a dive's ⋯ *Add profile*. + is not the way in (owner, 2026-12-13). The pairing step names #100. The profile step follows 14.
- **03:** the map and site steps follow 09 and 12. Filters are marked *not v1*.
- **05:** popovers become pages, and the new centre follows 06. *Log a dive here* is drawn dashed, marked #157.

The tab bar note covers every phone frame. The canvas draws the inverted pill, and the build uses the native iOS bar on purpose (§0.6 L95). This is said once, on the overview, not redrawn.

**Note only.**
- 01: the capsule holds search and +; the funnel is not v1.
- 02: the button is 48.
- 13: the built Stats is b4's strip 2. Deepest and average depth stay in ink.
- 18: its v1 tags are false.
- 19 and 20: the 16 column, the refusal inside the card, and the footer hairline (§0.6 L301).

**Mark not v1.** 07, 08, 11, 15–17, Flow 04.

**Fix false sentences.**
- b30, "the web has no Map pill", and b5, "Show on map gets ↗ on the web": both false since #26.
- Page G's header: "Settings › Account & sync" and "gates nothing".
- Page C's header: "popovers".
- Overview card B still says "autocomplete", and cards B, C and E carry no *not v1*.
- c39b still mentions planned dives.

## How it is drawn

- **Source of truth.** The app on `main` when each page is drawn. The builder reads `src/screens`, `src/components`, `src/theme/styles.ts` and `src/i18n/en.ts` / `cs.ts`, and measures layouts from simulator screenshots taken with invented demo data.
- **Frames.** Rendered from the app's real screens with invented data, then turned into HTML (found while building page A, 13 Dec): exact, editable, and one command to redo.
- **Kit.** For what the app cannot render, the kit-drawn style of the recent boards: `kit58.py` (kept copies in the main checkout's `.superpowers/kept/issue-*/canvas/`), extended as needed. Icons come from `src/components/icons/conditionIconData.ts`.
- **Map frames** are composites over a simulator map capture, as in #30 and #113.
- **Ids stay.** Each strip keeps its id (`s03` …) and its place on the page, before its settled boards.
- **Frames.** Dark and light, keeping each frame's language and the strip's own example data: Vrak Teti, #128, 28.4 m, Nautica Vis. This keeps strips, flows and the designer's notes comparable.
- **Height.** A frame is one phone height (393 × 852) where the strip's point fits in the opening screen. A screen whose point is its whole length, like 03 and 12, gets one tall frame per theme, as strip 12 already has.
- **Tokens column.** The *new values to tokenise* column becomes one line saying the frames are drawn from `styles.ts` and there is nothing new to tokenise. A value the build hard-codes that should be a token is noted there.
- **The designer's original frames are replaced.** The canvas version history keeps them, and each note says *Redrawn for #37 on <date>; the designer's drawing is in the canvas history before version <v>*.

## How it is published

- **Order:** A → B → C → D → G → Flows, then the notes, marks, headers and overview in one pass, then the repo PR.
- **Each page:**
  1. Read it live from the artifact.
  2. Splice in only the strips that changed.
  3. Check for duplicate ids, dangling `url(#…)` and div balance.
  4. Preview it locally.
  5. Publish it as one patch.
  6. The owner looks before the next page starts. A fix goes in before moving on.
- **No Work in progress board.** These drawings record built state, not choices to make. A question a drawing raises goes to the owner in chat, one message per page at most.
- **The PR** is branch `issue-37-canvas-in-line`, `Closes #37`. It carries:
  - this spec;
  - in DESIGN.md:
    - a §0.6 paragraph: the canvas is kept in line, a redrawn strip carries *changed on purpose*, and a settling board redraws its strip;
    - a §10 entry for #37, recording the kicker dropped, import kept off + on purpose, and search plus the place-page history parts left as targets with their issues;
    - the lifted-mark entry marked superseded by #84;
    - L1407 made past tense;
    - §0.6's "the canvas draws X" sentences made true;
  - CLAUDE.md's *The visual target* and *Design first*: when a board settles, the strip above it is redrawn as built.
  The canvas link stays out of the repo, the issue and the PR.

## Settled with the owner (2026-12-13, after the builder check)

1. **From now on, a settled board redraws its strip.** When a board moves from Work in progress to its group's page, the strip above it is redrawn as built, in the same move. This keeps the strips true, and the next #37 never comes. It goes into CLAUDE.md (*The visual target* and *Design first*) and into DESIGN.md beside the rule that the canvas is kept in line. So #37's drawing scripts are kept for reuse in `.superpowers/kept/issue-37/`, with a KEPT.md saying how to redraw one strip.
2. **Search (10) is a target, not a departure.** The canvas's one search, grouping sites, dives and centres, stays drawn dashed and marked **#165**. What 10 draws as built, and on purpose: the field docked at the bottom on the keyboard, the × way out, and dive results. Today the build searches sites and centres in their own directories.
3. **Site and centre page (12):**
   - *Log a dive here*, a centre's own figures and *Sites you dived from here* stay targets. They are drawn dashed on 12, on 09 and in Flow 05. *Log a dive here* is **#157**, filed from the owner's pass of 12 Dec; the centre's two parts are **#166**.
   - The "Dive site" kicker is **dropped**: a §10 line, and 12 is drawn without it.
4. **Importing is deliberately not on +.** + stays one tap to a new dive. A file comes in through Settings › Data import, and a profile through a dive's ⋯ *Add profile* (#25). This gets a §10 line. Flow 02's first step is redrawn as built, and its pairing step names #100.

5. **The surface interval stays on the dive's page** (2026-12-13, found while drawing 04). The designer's form showed it computed under the depth. The form holds only what the diver fills in. This gets a §10 line.

## The builder's calls, made in this session (check them)

- **Measurements follow the build,** as on every board since #63. Frames are drawn on `styles.ts`'s numbers. A `styles.ts` comment naming the canvas counts as a record, since it went through a PR. Only a difference visible at a glance, side by side, with no record anywhere, goes to the owner.
- **DESIGN.md's "the canvas draws X" sentences.** Those in §0.6, which describes the app as built, are reworded where a redraw makes them false (for example L159, L163, L196 and L301 once 21 is redrawn). Dated §10 entries stay as history, except two: L1395, which is marked superseded by #84, and L1407, which is made past tense.
- **The table is the starting list, not the limit.** A strip on it gains a state when that state is built and decided. 06 gains a *Did you mean …?* frame (`form.didYouMean`; §0.6 L212, §2.3). A *note only* strip turns into a redraw only if drawing its page shows a settled decision drawn the wrong way.
- **The tab bar.** Redrawn frames keep the canvas's capsule tab bar, as the boards do. The native bar is a single note on the overview.
- **Page C's order is left as it is.** Strips 10–12 sit after the boards, so 12's note names its boards *above* it.

## Left to the builder

- Which states each redrawn strip shows. Keep the old strip's states where they still exist; where one is gone (a popover), show the built state that took its place.
- Splitting the kit, scripts and previews (`.superpowers/kept/issue-37/`).
- Wording of notes, within the rules above.

## Done when

- Every strip in the table is redrawn with its note, or marked as planned with its issue.
- Every *note only* and *not v1* item carries its line or mark, and the false sentences are fixed.
- DESIGN.md and CLAUDE.md say the canvas is kept in line. The PR is open, and the owner merges.

# The design canvas draws what was built on purpose: implementation plan

> **For agentic workers:** this plan is executed natively (superpowers:executing-plans), one page at a time. The owner looks at each published page before the next one starts. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every stale reference strip on the design canvas shows its screen as built on `main`, with a line saying why it differs from the designer's drawing.

**Architecture:** A Jest harness renders the app's real screens with invented data, and a converter turns each rendered tree into HTML phone frames on the app's own styles. A splice script swaps one strip's element in a freshly read canvas page, runs the checks and writes the page to publish. The repo itself changes only in DESIGN.md and CLAUDE.md, in one PR at the end.

**Tech Stack:** Python 3 standard library, headless Chrome for checking, the artifact tools for reading and publishing.

**Spec:** [docs/superpowers/specs/2026-12-11-canvas-in-line-design.md](../specs/2026-12-11-canvas-in-line-design.md)

## Global Constraints

- The canvas link, Supabase URLs, keys and real dive data never enter the repo, the PR or an issue.
- A difference is redrawn as built only when DESIGN.md, a settled board or a `styles.ts` comment records it. Anything else goes to the owner.
- Unbuilt targets stay drawn, dashed, with their issue: grouped search #165, *Log a dive here* #157, a centre's history #166, reviews #43.
- A strip keeps its id, its place on the page, its languages and its example data.
- Boards are not redrawn. Only a sentence that is now false changes.
- No app code.

## Review Focus

- **Another session publishes the canvas between the read and the publish.** The publish names the version it read and is refused on a conflict; then read again and splice again.
- **A screen changes on `main` after its strip is drawn** (#152–#163 are open). The note names the commit it was drawn from.
- **Czech text is longer than English.** Every Czech frame is rendered and looked at; nothing is clipped or overlaps.
- **Two elements share an id, or a clip path points at nothing.** The splice script refuses to write the page.
- **A link to a strip breaks** (`#s03` and the nav pills). Ids stay the same, and the script checks that every in-page `href="#…"` resolves.

## Files

All drawing tools live in the main checkout's git-ignored `.superpowers/kept/issue-37/canvas/`:

- `tools/strips-<page>.test.tsx` and `tools/render.sh`: render a page's screens from a checkout into `trees/`, in both themes and languages.
- `tree2html.py`: a rendered tree as the canvas's inline HTML.
- `kit37.py`: the strip round the frames: its note, *Changed on purpose*, and the boards behind it.
- `gen_a.py` … `gen_g.py`, `gen_flows.py`: one per page. Each writes `out/<id>.html` per strip.
- `kit58.py`, `gen5.py`: the boards' hand-drawn kit, for what the app cannot render yet (the dashed targets).
- `splice37.py <live page> <out page> <id>…`: replaces each `div#<id>` with `out/<id>.html`, then checks.
- `render.py <page> <id>…`: renders one strip to `png/<id>.png`.
- `KEPT.md`: how to redraw one strip when a board settles.

## The round, for every page task

1. Read the screens on `main` (`src/screens`, `styles.ts`, `en.ts`, `cs.ts`) and the settled boards for each strip.
2. Draw, render, and look at every frame beside the source.
3. Read the canvas version again. If it moved, read the page again.
4. Splice. Expected: `ids ok · refs ok · divs ok`, and only the named strips differ from the live page.
5. Publish with `mode: patch` and `base_version`.
6. Show the owner the page with a list of what changed. Wait for his word.

---

### Task 1: Tools, and page A (strips 03 and 04)

- [x] Write the harness, the converter, `kit37.py`, `splice37.py` and `KEPT.md`. Check the splice by replacing `s03` with itself: the output is byte-identical to the input.
- [x] 03: the whole detail in dark English and light Czech, one tall frame each, and the ⋯ sheet in both themes for a dive without a profile.
- [x] 04: the whole form in dark English and light Czech, with carried values, a focused field and a cleared Buddy.
- [x] The round: published 13 Dec. The owner keeps the surface interval off the form.

### Task 2: Page B (strips 05 and 06)

- [x] 05: *Choose a site* and *Choose a centre* with a word typed, both themes, and the list before typing.
- [x] 06: redrawn from the app, nine frames. *Choose on map* solid, the subtitle, *Who sees it* in the footer, *Not set*, and one new frame for *Did you mean …?*.
- [x] The round: published 13 Dec. The owner asked for the map on 05, and it is there.

### Task 3: Page C (strips 09, 10 and 12)

- [x] 09: map frames composed over simulator captures. The map, a selected place with its sheet, the filter sheet, and a centre, in both themes.
- [x] 10: the phone search docked at the bottom. Dive results solid, site and centre groups dashed and marked #165. Wide frames marked *not v1*.
- [x] 12: the site page and the centre page as built. #157, #166 and #43 dashed. No kicker.
- [x] The round: published 13 Dec. The centre page's row gap is #169.

### Task 4: Pages D and G (strips 13, 14, 19, 20 and 21)

13, 19 and 20 were to get a note only. Rendering them costs little, so they are redrawn too.

- [x] 14: the imported dive as built, with the RMV trace and the scrub readout.
- [x] 21: Settings as a guest and signed in, as built.
- [x] 13: Stats, all time and one year. 19 and 20: the account, with the ring while it signs in.
- [x] The round: published 13 Dec. The owner had nothing against it, and Settings' headings went to #163.

### Task 5: Flows (01, 02, 03 and 05)

- [x] Every step redrawn from the app, with new renders for the Dives list, the import, *Add profile*, a buddy and places never dived. Flow 02 starts from Settings › Data import; pairing is #100, dashed.
- [x] 01's step 5 is the buddy row as built. 03's filters and all of 04 are marked *not v1*.
- [x] The round: published 13 Dec. The owner sets the flows aside: he goes through them later, one at a time.

### Task 6: Notes, marks, headers and the overview

- [x] 01 and 02 redrawn too (the Dives renders exist since task 5), a note line on 18. The tab bar note on the overview.
- [x] *Not v1* marks on 07, 08, 11 and 15–17, and on the overview's cards B, C and E.
- [x] The false sentences the spec lists: b30, b5, the headers of C and G, card B's title, c39b.
- [x] Re-run the audit against the published pages: every strip is current, marked, or a target with its issue.
- [x] The round: published 13 Dec with the rest.

### Task 7: The repo PR

- [x] DESIGN.md: the §0.6 paragraph, §0.6's *the canvas draws X* sentences made true, the §10 entry for #37, the lifted-mark entry marked superseded by #84, and the #37 sentence in the past tense.
- [x] CLAUDE.md, *The visual target* and *Design first*: when a board settles, the strip above it is redrawn as built in the same move.
- [ ] Rebase on `main`, run CI's checks, and ask before pushing. The PR body says `Closes #37`.

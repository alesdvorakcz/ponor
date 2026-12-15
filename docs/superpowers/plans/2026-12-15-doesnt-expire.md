# A card that doesn't expire (#144): implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a card can say *Doesn't expire*, stored on its own beside its date. An empty *Expires* reads *Not set*.

**Architecture:** one boolean column `never_expires` beside `expires_on`, on the phone and on the server, and never true beside a date: wherever the two arrive together, the date wins. Sync and the JSON export carry it with no new plumbing. The page sets it with a pill under *Expires* and shows it in the row as a value. The Settings row says it.

**Tech stack:** Expo SDK 58, React Native, TypeScript, Drizzle + expo-sqlite, Supabase Postgres (plpgsql), Jest + @testing-library/react-native.

**Spec:** `docs/superpowers/specs/2026-12-15-doesnt-expire-design.md`

## Global constraints

- **The date wins.** `never_expires` is true only while `expires_on` is null: in the repository, in `push_changes`, in `fakeSyncServer`, in the refusal and on the page.
- Words: `certification.neverExpires` (*Doesn’t expire* / *Nevyprší*) is the pill and the value. A new `certification.noExpiry` (*doesn’t expire* / *nevyprší*) is the Settings row. No other new words; *Not set* is `form.notSet`.
- Ink only, no colour and no mark on an expiry (§0.1). New text styles go in `src/theme/styles.ts`, never as literals.
- Cards saved before #144 read *Not set*: the column defaults to false, and no data step guesses.
- *Applying #144* is pasted by the owner **before the merge**, because ponor.app goes out from `main` at the merge. Repo docs never claim what is on the project. *Applied* logs only runs the owner reported.
- Every comment this makes false is corrected in the same task. That includes "a null expiry is a card that does not expire" in `domain/certifications.ts`, `DateTimeField.tsx`, `CertificationScreen.tsx` and their tests.
- Each task's own suites must be green before its commit. Before the PR: `npm run typecheck && npm run lint && npm test -- --ci`.
- Public repo: no artifact links, project URLs or personal data in commits, the PR or comments.

## Review focus

1. **A row that holds both** (a hand-edited database, an old export read back): the date shows, Settings says *expires …*, and the page has no pill and no *Doesn't expire*. (Tasks 3, 4)
2. **A build from before #144 pushes a date** onto a card the server holds as *Doesn't expire*: the flag goes. The same build saving the card without a date keeps the flag. (Task 2)
3. **Pill, then ×, then leave:** nothing changed, so no discard question. Pill, then leave: the question comes. (Task 4)
4. **Czech at a large text size:** the label, *Nevyprší* and the × share the row without overlapping, and the pill wraps rather than running out. (Task 5)
5. **On the web, after ×** the date input is back, takes a typed date, and that date is what is saved. (Tasks 4, 5)

---

### Task 1: the column on the phone

**Files:**
- Modify: `src/db/schema.ts` (`certifications`, ~296-312, and its doc comment), `src/domain/types.ts` (`Certification`, ~449-466), `src/db/certifications.ts`
- Create: `src/db/migrations/0022_never_expires.sql` (+ `meta/0022_snapshot.json`, `_journal.json`, `migrations.js`, from `npm run db:generate`)
- Test: `src/db/migrationUpgrade.test.ts`, `src/db/certifications.test.ts`. Also every fixture that builds a `Certification`, as `tsc` lists them: `CertificationScreen.test.tsx`, `SettingsScreen.test.tsx`, `display.test.ts`, `dataExport.test.ts`, `domain/certifications.test.ts`, `cloud/sync.test.ts`.

**Produces:** `Certification.neverExpires: boolean`; column `never_expires integer NOT NULL DEFAULT false` (`integer('never_expires', { mode: 'boolean' }).notNull().default(false)`), right after `expiresOn`; `withOneExpiry<T extends object>(input: T): T` in `db/certifications.ts`, applied after `withNormalisedDates` in `createCertification` and `updateCertification`.

- [ ] **Step 1: Write the failing tests**
  - `migrationUpgrade.test.ts`: `describe('0022: a card says it does not expire (#144)')`. Seed through `0021_report_queue` a card with `expires_on` null and one with `'2027-07-14'`, plus `sync_state.last_pulled_at`. After 0022: both rows have `never_expires = 0`, the dates are unchanged, and `last_pulled_at` is unchanged (no watermark reset: every server row is false at the paste).
  - `certifications.test.ts`:
    - `createCertification(db, { neverExpires: true })` reads back `neverExpires: true, expiresOn: null`.
    - `{ neverExpires: true, expiresOn: '2027-07-14' }` stores `neverExpires: false` and the date.
    - `updateCertification(id, { expiresOn: '2027-07-14' })` on a flagged card clears the flag.
    - `updateCertification(id, { neverExpires: true })` on a dated card empties the date.
    - A patch `{ neverExpires: true }` on a card already flagged returns it with `updatedAt` unchanged.
    - A card created with nothing about expiry reads `neverExpires: false`.
- [ ] **Step 2: Run them and see them fail:** `npx jest src/db/migrationUpgrade.test.ts src/db/certifications.test.ts`. The new tests fail on `never_expires` / `neverExpires`.
- [ ] **Step 3: Implement.**
  - Add the column and the type field, then run `npm run db:generate`.
  - Rename the generated file and tag to `0022_never_expires`, as 0019–0021 were. Put a header comment on the SQL in their style: a card that does not expire (#144), false on every row an installed build left behind, which reads *Not set*.
  - `withOneExpiry`: when the write carries a non-null `expiresOn`, `neverExpires` becomes false. When it carries `neverExpires: true` and no `expiresOn` key, `expiresOn` becomes null. A key absent stays absent.
  - The "five columns, `string | null`" comments in `updateCertification` and `toCertification` now name the flag.
  - Add `neverExpires: false` to every fixture `tsc` names.
- [ ] **Step 4: Run them and see them pass:** the same command and `npm run typecheck`. All green.
- [ ] **Step 5: Commit:** `git commit -m "A card can say it does not expire, on the phone (#144)"`

### Task 2: the server, sync and the paste

**Files:**
- Modify: `supabase/migrations/20260902090100_schema.sql` (`certifications`, ~260-275), `supabase/migrations/20260902090300_sync_rpcs.sql` (the certifications block, ~455-480), `src/testing/fakeSyncServer.ts` (`blank`, `push`), `supabase/README.md`
- Test: `src/cloud/sync.test.ts` (the card round trip near line 1530), `src/testing/fakeSyncServer.test.ts`, `src/db/schemaParity.test.ts` and `src/db/syncRpcParity.test.ts` (should pass unchanged)

**Consumes:** Task 1's column.

- [ ] **Step 1: Write the failing tests**
  - Round trip: a flagged card pushes `never_expires: true` and comes back flagged on a second phone. A row seeded on the server without the flag, from before #144, pulls as `neverExpires: false`.
  - Fake server, both for a held card with `never_expires: true`:
    - A raw push that leaves `never_expires` out, as a build from before #144 does, keeps it true.
    - A raw push carrying `expires_on: '2027-07-14'` and no `never_expires` answers `never_expires: false` with the date.
  - A new card pushed with neither key gets `never_expires: false`.
- [ ] **Step 2: Run them and see them fail:** `npx jest src/cloud/sync.test.ts src/testing src/db/schemaParity.test.ts src/db/syncRpcParity.test.ts`. They fail on the missing column, and parity fails both ways.
- [ ] **Step 3: Implement**
  - File 2: `never_expires boolean not null default false,` after `expires_on text,`. One comment line: never true beside a date (DESIGN.md §6).
  - File 4: `never_expires` in the insert column list. Insert it as `coalesce(incoming.never_expires, false) and incoming.expires_on is null`, and set it to the same expression in `on conflict … do update`. One comment line on why the date wins: a build from before #144 sends dates and no flag.
  - `fakeSyncServer`: `blank()` reads `default false` / `default true` as booleans. After the overlay in `push`, for `certifications`: `stored.never_expires = stored.never_expires === true && stored.expires_on === null`.
  - `supabase/README.md`:
    - Add a section `### Applying #144 to a project that already has files 1–14`, after *Applying #176*, in #63's shape. It holds one `begin … commit` with `alter table public.certifications add column if not exists never_expires boolean not null default false;` and the whole of file 4. **Paste it before the merge**: the web app goes out at the merge and its pull refuses a card without the column. What each half alone does: with only the alter, the old `push_changes` drops the flag; with only file 4, every push fails. A build from before #144 keeps syncing, and its date clears the flag. It can be pasted again. Close with a check query: the column's type and default, and `count(*) filter (where never_expires and expires_on is not null) = 0`.
    - In *Applied*, add two entries:
      - **The twentieth run, 2026-12-13 (#14):** *Applying #14*, pasted by the owner before its PR merged, all six checks true.
      - **#176's template, 2026-12-13:** not a numbered run, because it is no SQL. The *Magic link* template, pasted by the owner after the merge; a reset on ponor.app worked for him.
  - **Prove the paste on a throwaway Postgres** with `.superpowers/kept/issue-31/pgcheck` (in the main checkout; rewrite its paths first, as its notes say). Run both the fresh files 1–14 and the upgrade path: today's files, then the section, then the section again. In each, show the two fake-server cases in SQL against `push_changes`, plus the check query. Record what ran in the PR body, not in the README.
- [ ] **Step 4: Run them and see them pass:** the same jest command. Green.
- [ ] **Step 5: Commit:** `git commit -m "The server keeps a card's doesn't-expire, and a date wins (#144)"`

### Task 3: what a card means, the export and the Settings row

**Files:**
- Modify: `src/domain/certifications.ts`, `src/domain/dataExport.ts` (`EXPORT_VERSION`), `src/format/display.ts` (`formatCertificationSummary`), `src/i18n/en.ts`, `src/i18n/cs.ts`
- Test: `src/domain/certifications.test.ts`, `src/domain/dataExport.test.ts`, `src/format/display.test.ts`, `src/screens/SettingsScreen.test.tsx`

**Consumes:** `Certification.neverExpires`.

**Produces:**
- `CertificationFields = Pick<Certification, 'agency' | 'course' | 'cardNumber' | 'issuedOn' | 'expiresOn' | 'neverExpires'>`
- `CERTIFICATION_FIELDS` keeps the five that hold text, and `export type CertificationTextField = (typeof CERTIFICATION_FIELDS)[number]`
- `certificationRefusal(fields).stored.neverExpires = fields.neverExpires && stored.expiresOn === null`; a card is empty only if the five are null **and** `stored.neverExpires` is false
- `formatCertificationSummary(certification: Pick<Certification, 'cardNumber' | 'issuedOn' | 'expiresOn' | 'neverExpires'>, expiry)`

- [ ] **Step 1: Write the failing tests**
  - Refusal:
    - A card holding only `neverExpires: true` is accepted.
    - `stored` for `{ neverExpires: true, expiresOn: '2027-07-14' }` has `neverExpires: false`.
    - The field-list test becomes `[...CERTIFICATION_FIELDS, 'neverExpires'].sort()` equal to `Object.keys(fields()).sort()`.
  - Export: the JSON's `version` is 5, and a flagged card carries `"neverExpires": true`.
  - Summary:
    - `{ cardNumber: '1702334', issuedOn: '2021-06-12', expiresOn: null, neverExpires: true }` gives `#1702334 · issued 12 Jun 2021 · doesn’t expire`. The Czech line is `č. 1702334 · vydáno 12. 6. 2021 · nevyprší`.
    - Both a date and the flag show the date line only.
    - Neither shows nothing about expiry.
  - Settings: a flagged card's row reads `… · doesn’t expire`.
- [ ] **Step 2: Run them and see them fail:** `npx jest src/domain/certifications.test.ts src/domain/dataExport.test.ts src/format/display.test.ts src/screens/SettingsScreen.test.tsx`.
- [ ] **Step 3: Implement**
  - Domain as in *Produces*. Rewrite `certificationExpiry`'s doc comment: null is no date, or no readable one; the flag is a different question.
  - `EXPORT_VERSION = 5`, with a line in its list: a card's `neverExpires` (#144); in 4 and lower an empty `expiresOn` was either state.
  - Summary: push `t('certification.noExpiry')` when `expiresOn === null && neverExpires`.
  - i18n `noExpiry` in both files, beside `expires` / `expired`.
- [ ] **Step 4: Run them and see them pass:** the same command and `npm run typecheck`. Green.
- [ ] **Step 5: Commit:** `git commit -m "A card that doesn't expire says so in Settings and in the export (#144)"`

### Task 4: the page

**Files:**
- Modify: `src/components/DateTimeField.tsx`, `src/components/DateTimeField.web.tsx`, `src/theme/styles.ts` (`formFieldPickerWords: rowValueSans`, beside `formFieldPickerText`), `src/screens/CertificationScreen.tsx`
- Test: `src/components/DateTimeField.test.tsx`, a new `src/components/DateTimeField.web.test.tsx` (imports `./DateTimeField.web` directly), `src/screens/CertificationScreen.test.tsx`

**Consumes:** `CertificationFields.neverExpires`, `CertificationTextField`, `certificationRefusal`.

**Produces:** `DateTimeFieldProps.stated?: string`. A value in words, drawn while the field holds no value: `formFieldPickerWords`, the × shown when `onClear` is given, and a screen reader hears `field.labelValue` with the words. On the web the words stand where the `<input>` is until × empties them.

- [ ] **Step 1: Write the failing tests**
  - `DateTimeField` (native):
    - With `stated="Doesn’t expire"` and no value it shows the words with `formFieldPickerWords`, has a × that calls `onClear('')`, and is labelled `Expires, Doesn’t expire`.
    - With a value, `stated` is ignored.
  - Web: with `stated` and no value there is no `<input>`, the words show, and × calls `onClear('')`. Without `stated` the input is there as today.
  - `CertificationScreen`:
    - A new card's *Expires* reads *Not set*, and the *Doesn’t expire* pill is there.
    - Pressing the pill puts *Doesn’t expire* in the row and the pill goes. Saving writes `{ neverExpires: true, expiresOn: null }`.
    - × brings back *Not set* and the pill.
    - A picked date replaces the words and saves `neverExpires: false`.
    - A dated card has no pill.
    - A row holding both shows the date and no pill.
    - Pill then leave asks to discard. Pill then × then leave does not.
    - A card holding only *Doesn’t expire* saves.
  - Rewrite the old test near line 250 that expected *Doesn’t expire* as the empty word.
- [ ] **Step 2: Run them and see them fail:** `npx jest src/components/DateTimeField src/screens/CertificationScreen.test.tsx`.
- [ ] **Step 3: Implement**
  - `stated` in both fields, as in *Produces*.
  - The page:
    - `draftFor` seeds `neverExpires: certification?.neverExpires === true && expiresOn === null`.
    - `edit` takes a `CertificationTextField`. Writing a non-empty `expiresOn` clears the flag.
    - The pill sets `{ neverExpires: true, expiresOn: null }`. *Expires*' `onClear` sets `{ expiresOn: '', neverExpires: false }`.
    - The dirty check adds `draft.neverExpires !== openedWith.neverExpires`.
    - *Expires* drops its placeholder override; *Not set* is the field's own.
    - `stated={draft.neverExpires ? t('certification.neverExpires') : undefined}`.
    - Under the row, when `!draft.neverExpires && (draft.expiresOn ?? '').trim() === ''`, a `PillRow` with `OutlinePill` *Doesn’t expire*, before the `FieldNote`.
  - Rewrite the comments that called an empty expiry a card that does not expire.
- [ ] **Step 4: Run them and see them pass:** the same command, then `npm run typecheck && npm run lint`. Green.
- [ ] **Step 5: Commit:** `git commit -m "Doesn't expire is a pill under Expires, and an empty Expires reads Not set (#144)"`

### Task 5: the record, the look, and the PR

**Files:** `DESIGN.md` (§0.6 ~line 178, §6 ~line 975, §10 at its end)

- [ ] **Step 1: DESIGN.md**
  - §0.6: the *Not set* rule loses *"A certification's Expires with no date reads Doesn't expire …"*. In its place: *Doesn't expire* is a value set by a pill under the row (#144).
  - §6 `certifications`: `never_expires` (bool, default false, never beside a date: the date wins on the phone and in `push_changes`); export version 5.
  - §10, a new entry for #144 in #153's shape:
    - the owner's picks A · A (2026-12-15) and what B was;
    - the storage call and the two options it beat (a state column, a sentinel date);
    - the date wins, and why: old builds send dates and no flag;
    - saved cards read *Not set*;
    - export version 5.
- [ ] **Step 2: Look at it**
  - On the simulator, in a dev build of this worktree: a new card, the pill, the value with ×, a date, and Settings. Dark and light, English and Czech, and the largest accessibility text size.
  - In the browser (`npm run web`): the words with ×, then × and a typed date, saved and read back.
  - Fix what is wrong, then re-run the suites it touches.
- [ ] **Step 3: Gates:** `npm run typecheck && npm run lint && npm test -- --ci`. All green.
- [ ] **Step 4: Commit and PR**
  - Commit the DESIGN.md change: `git commit -m "DESIGN.md: a card that doesn't expire (#144)"`.
  - Rebase on `origin/main`, push, and open a PR whose body says `Closes #144` and names *Applying #144* as the paste before the merge. Include what the throwaway Postgres proved and what was looked at.
- [ ] **Step 5: The owner's paste:** when Aleš reports *Applying #144* pasted and its check, log it in *Applied* as the twenty-first run, in the PR, before he merges.

**After the merge (not this plan):**
- Board b144 moves to canvas page G beside strip 21.
- Strip 21 is redrawn as built.
- The certification page gets its first as-built frames.
- #22 is ticked.
- The worktree and the branch are cleaned up.

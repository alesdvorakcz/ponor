# Settings becomes a hub of pages (#163) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Settings becomes a short hub of rows that open five pages (*Account & data*, *Certifications*, *My gear*, *Preferences*, *About*), as approved on board b163 (pick A) and recorded in issue #163.

**Architecture:** Section by section, each block of today's `SettingsScreen` moves to a screen of its own with its state, handlers, helpers and tests, and a hub row takes its place on Settings, so every commit leaves every act reachable. `/account` stays the sign-in page and mail-link landing; its signed-in branch renders the new `AccountDataScreen`. The last task orders the hub and deletes what nothing uses.

**Tech Stack:** Expo + expo-router (typed routes), React Native `StyleSheet` via `makeStyles(scheme)` in `src/theme/styles.ts`, i18next (`src/i18n/en.ts`, `cs.ts`), Jest + @testing-library/react-native.

**Spec:** `docs/superpowers/specs/2026-12-15-settings-hub-design.md`

## Global Constraints

- No colour or size literals in components: styles come from `makeStyles(scheme)` and the §0.2 tokens; a new style gets a name in `styles.ts`.
- Every word in both `en.ts` and `cs.ts`. New words, verbatim: `settings.accountData` *Account & data* / *Účet a data*; `settings.preferences` *Preferences* / *Předvolby*; `settings.about` *About* / *O aplikaci*; `settings.notSignedIn` *Not signed in* / *Nepřihlášeno*; announcements `settings.openAccountData` *Open account & data* / *Otevřít účet a data*, `settings.openPreferences` *Open preferences* / *Otevřít předvolby*, `settings.openCertifications` *Open certifications* / *Otevřít certifikace*, `settings.openGear` *Open my gear* / *Otevřít moji výbavu*, `settings.openAbout` *Open about* / *Otevřít informace o aplikaci*. The admin row's label is `settings.adminSection` (*Admin* / *Správa*), its announcement the existing `settings.openAdmin`.
- Routes are absolute and typed: `/account-data`, `/preferences`, `/certifications`, `/gear` (`src/app/gear/index.tsx`), `/about`, each a one-line `export { default } from '../screens/XScreen';` like `src/app/account.tsx`.
- Every page: root-stack screen over the tabs, `BackControl` (Task 1) at the top, title in `styles.settingsHeading`, content in `styles.settingsContent` with `paddingBottom: screenBottomInset(insets.bottom)`.
- A heading that repeats the page title is not drawn; every heading kept sits inside the same `View` as its rows.
- Code moves with its comments: the rationale comments travel with the code they explain and are edited only where a fact changed (where a section stands, what is above it).
- Checks are CI's: `npm run typecheck`, `npm run lint`, `npm test -- --ci`. All three pass at every commit.

## Review Focus

- **A long address on the hub** (`a.very.long.name@subdomain.example.com`, large text): the value ellipsizes at one line and the label *Account & data* stays whole. Test in Task 1.
- **A count that could not be read** (`useCertifications`/`useGearItems` `error` set): the row shows only its ›, never *0*. Test in Task 8.
- **Signing out while an export runs, and the other way round**: one `acting` on *Account & data* dims *Sign out* during an export and the export pills during a sign-out. Test in Task 7.
- **A mail link landing on `/account` signed in**: the *Account & data* content shows with the link's news (*address confirmed*, adoption sentence). Test in Task 7.
- **A deletion that ends the session on *Account & data***: the notice saying what was deleted stays on the page after the session ends (the guest version replaces the account block, the notice outlives it). Test in Task 6.

---

### Task 1: The hub row, the back control and the words

**Files:**
- Create: `src/components/SettingsHubRow.tsx`, `src/components/SettingsHubRow.test.tsx`, `src/components/BackControl.tsx`
- Modify: `src/screens/AccountScreen.tsx` (its local `BackControl` → the shared one), `src/i18n/en.ts`, `src/i18n/cs.ts`, `src/theme/styles.ts` (only if a hub-row style is missing), `src/theme/pressableParity.test.ts` (an entry for the new row)

**Interfaces:**
- Produces: `SettingsHubRow({ label, value, mono = false, announce, onPress, scheme }: { label: string; value?: string; mono?: boolean; announce: string; onPress: () => void; scheme: ColorScheme }): JSX.Element` — `formField` + `formFieldRow`, label in `settingsAccountLabel` (`settingsRowInk`), then a `settingsValueEnd` holding the value (`settingsHelpAddress` when `mono`, else `settingsLocationStatus`; `numberOfLines={1}`, the value shrinks, the label does not) and `<RowMark kind="page" />`. `accessibilityRole="button"`, `accessibilityLabel` = `value ? \`${announce}, ${value}\` : announce`.
- Produces: `BackControl({ styles, onPress = backToSettings }: { styles: Styles; onPress?: () => void })` — `AccountScreen.tsx:1068`'s, moved unchanged.
- Produces: the words in Global Constraints.

- [ ] **Step 1: Write the failing tests** in `SettingsHubRow.test.tsx`: `draws the label, the value and the page mark`; `sets a count or an address in mono and a summary in sans` (compare the value's style to `makeStyles(scheme).settingsHelpAddress` / `.settingsLocationStatus`); `draws only the mark when there is no value`; `keeps the label whole and gives the value one line` (value `numberOfLines === 1`, label has no `numberOfLines`); `announces what pressing does, then the value` (`'Open account & data, jana@example.com'`); `calls onPress when pressed`.
- [ ] **Step 2: Run** `npx jest src/components/SettingsHubRow.test.tsx` — FAIL, module not found.
- [ ] **Step 3: Implement** `SettingsHubRow`, move `BackControl` to `src/components/BackControl.tsx` (AccountScreen imports it), add the words.
- [ ] **Step 4: Run** `npx jest src/components/SettingsHubRow.test.tsx src/screens/AccountScreen.test.tsx src/theme` — PASS; then `npm run typecheck && npm run lint`.
- [ ] **Step 5: Commit** `git commit -m "A row that opens a page of Settings, and the words for the hub (#163)"`

### Task 2: About

**Files:**
- Create: `src/screens/AboutScreen.tsx`, `src/screens/AboutScreen.test.tsx`, `src/app/about.tsx`
- Modify: `src/screens/SettingsScreen.tsx` (help section out, *About* row in its place), `src/screens/SettingsScreen.test.tsx` (`describe('help')` out), `src/theme/pressableParity.test.ts` (*Contact us* now in `AboutScreen.tsx`)

**Interfaces:**
- Consumes: `SettingsHubRow`, `BackControl` (Task 1).
- Produces: `AboutScreen` (default export) — title `settings.about`, the *Contact us* row (`supportHref`, `openContactUrl`, `settings.helpNote` caption) with no heading.

- [ ] **Step 1: Move `describe('help', …)`** from `SettingsScreen.test.tsx:2807` to `AboutScreen.test.tsx`, rendering `<AboutScreen />` with the mocks it needs (`../platform/openContact`, safe-area). Add `it('is titled About and draws no Help heading')`. In `SettingsScreen.test.tsx` add `it('opens About from its row')`: press `settings.openAbout`, expect `router.push` with `'/about'`.
- [ ] **Step 2: Run** both files — FAIL.
- [ ] **Step 3: Implement** `AboutScreen` and the route; in `SettingsScreen` replace the help `View` by `<View><SettingsHubRow label={t('settings.about')} announce={t('settings.openAbout')} onPress={() => router.push('/about')} scheme={scheme} /></View>`.
- [ ] **Step 4: Run** `npx jest src/screens/AboutScreen.test.tsx src/screens/SettingsScreen.test.tsx src/theme` — PASS; typecheck, lint.
- [ ] **Step 5: Commit** `"About: Contact us on a page of its own (#163)"`

### Task 3: Certifications

**Files:**
- Create: `src/screens/CertificationsScreen.tsx`, `src/screens/CertificationsScreen.test.tsx`, `src/app/certifications.tsx`
- Modify: `src/screens/SettingsScreen.tsx` (wallet section and `CertificationRow` out, row in), its test (the wallet tests, lines ~783–1000, out), `src/theme/pressableParity.test.ts` (rows that moved)

**Interfaces:**
- Produces: `CertificationsScreen` — title `settings.certificationsSection`, the rows, *+ Add a certification*, the unreadable sentence, no heading. `CertificationRow` lives in this file.

- [ ] **Step 1: Move the wallet tests** to `CertificationsScreen.test.tsx` (mocks: `useCertifications`, `domain/datetime`, `useUnitSystem`, `expo-router`). Add `it('is titled Certifications and draws no heading of the same word')`. In the Settings test: `it('opens Certifications from its row, which says how many cards there are')` — two cards → row value `'2'`, push `'/certifications'`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** the screen and route; the Settings row reads `certifications.length` (value only when `resolved && error === undefined && length > 0`).
- [ ] **Step 4: Run** both files and `src/theme` — PASS; typecheck, lint.
- [ ] **Step 5: Commit** `"Certifications on a page of their own (#163)"`

### Task 4: My gear

**Files:**
- Create: `src/screens/GearScreen.tsx`, `src/screens/GearScreen.test.tsx`, `src/app/gear/index.tsx`
- Modify: `src/screens/SettingsScreen.tsx` (gear section, `GearRow`, the fold's state out; row in), its test (lines ~1010–1176 out), `src/theme/pressableParity.test.ts` (`settingsGearRow` entry → `GearScreen.tsx`)

**Interfaces:**
- Produces: `GearScreen` — title `settings.gearSection`, rows, *+ Add an item* (not while unreadable), *Retired · N* fold, no heading. `GearRow` lives in this file.

- [ ] **Step 1: Move the gear tests**; add `it('is titled My gear and draws no heading of the same word')`. Settings test: `it('opens My gear from its row, which counts the items in use but not the retired')` — three live + one retired → `'3'`, push `'/gear'`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement**; the row reads `offeredGear(items).length` under the same resolved/error rule as Task 3. `/gear` must not shadow `/gear/new` or `/gear/[id]` (a test or a manual `router.push('/gear/new')` from the page still opens the editor).
- [ ] **Step 4: Run** — PASS; typecheck, lint.
- [ ] **Step 5: Commit** `"My gear on a page of its own (#163)"`

### Task 5: Preferences

**Files:**
- Create: `src/screens/PreferencesScreen.tsx`, `src/screens/PreferencesScreen.test.tsx`, `src/app/preferences.tsx`
- Modify: `src/screens/SettingsScreen.tsx` (units, language, dives before Ponor, location access and their helpers `locationLabel`, `locationUnread`, `settingsUnreachable`, `LOCATION_ROW_KEYS`, `locationRowText`, `saveFailed` out; row in), its test (lines ~160–780 and 1207–1299: chips, count, location, row grammar, mono count), `src/theme/pressableParity.test.ts`

**Interfaces:**
- Produces: `PreferencesScreen` — `FormPage` (#154's keyboard bar), title `settings.preferences`, *Units*, *Language*, *Dives before Ponor* + captions, *Location access* row + caption, no *Location* heading; `useForegroundReturn(readPermission)` moves with it.

- [ ] **Step 1: Move the tests**; add `it('is titled Preferences and has no Location heading over Location access')`. Settings test: `it('opens Preferences from its row, which says the units and the language in force')` — metric + `'system'` on an English device → `'Metric · English'`; `'cs'` → `'Metric · Čeština'` in English, `'Metrické · Čeština'` in Czech.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement**; the row's value is `` `${formatUnitSystem(units)} · ${languageLabel(resolveLanguage(language))}` ``. Settings no longer needs `FormPage`'s keyboard handling but keeps its scroll and inset.
- [ ] **Step 4: Run** — PASS; typecheck, lint.
- [ ] **Step 5: Commit** `"Preferences on a page of their own (#163)"`

### Task 6: Account & data — the data

**Files:**
- Create: `src/screens/AccountDataScreen.tsx`, `src/screens/AccountDataScreen.test.tsx`, `src/app/account-data.tsx`
- Modify: `src/screens/SettingsScreen.tsx` (export, import, delete, their state, handlers and exported helpers `startOverTitle`, `startOverBody`, `deleteAccountTitle`, `deleteAccountBody`, `accountDeletedSentences` out; row in), its test (`data export`, `start over and delete account`, `data import`, `an act on its way` out), every importer of the moved helpers

**Interfaces:**
- Produces: `AccountDataScreen` — title `settings.accountData`; a guest: `AccountOfferCard` (→ `/account`) then *Data export*, *Data import*; signed in: an `accountBlock` slot (filled in Task 7) then *Data export*, *Data import*, *Delete*. `const acting = exporting !== null || importing || destructiveAct !== null` (Task 7 adds sign-out).
- Produces: the five helpers above, now exported from `AccountDataScreen.tsx`.

- [ ] **Step 1: Move the tests**; add `it('opens with the account card for a guest, then export and import, and no Delete')` and `it('keeps the notice of a deletion that ended the session on the page')` (delete account resolves, session becomes `null`, the notice is still in the tree and the card has appeared). Settings test: `it('opens Account & data from its row, which says the address signed in, or Not signed in')` (mono address; guest `'Not signed in'`; push `'/account-data'`).
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement**, moving the sections as they are (headings tight in their `View`s, `settings.destructiveNote` unchanged).
- [ ] **Step 4: Run** `npx jest src/screens` and `src/theme` — PASS; typecheck, lint.
- [ ] **Step 5: Commit** `"Account & data: export, import and the two that delete, on one page (#163)"`

### Task 7: Account & data — the account, and `/account` signed in

**Files:**
- Modify: `src/screens/AccountDataScreen.tsx`, `src/screens/AccountScreen.tsx` (signed-in branch, `runSignOut`, `confirmSignOut`, `signOutError`, `signOutTitle`/`signOutBody` out), `src/screens/AccountScreen.test.tsx` (`describe('signed in')`, `describe('signing out')` → `AccountDataScreen.test.tsx`), `src/screens/AccountDataScreen.test.tsx`

**Interfaces:**
- Produces: in `AccountDataScreen`, signed in: a section *Account* (`account.heading`): a read row *Signed in as* + address (`formField`/`formFieldRow`, `formFieldLabel`, mono value, ellipsized), `account.signedInSub`, the link news and adoption/replaced sentences (`useAuthLinkState`, `useNewPassword`, `adoptionSentence`, `replacedSentence`, as `AccountScreen.tsx:676–720`), the sign-out refusal inside this block, and *Sign out* as `<OutlinePill label={t('account.signOut')} running={signingOut} disabled={acting} />`. `acting` now includes the sign-out.
- Produces: `AccountScreen`: `if (session !== null && !signingIn) return <AccountDataScreen />;` — the form, the new-password form and the link states unchanged.

- [ ] **Step 1: Move the tests**; add `it('dims Sign out while an export runs, and the export while signing out')`, `it('shows Account & data, with the link’s news, when a mail link lands on /account signed in')` (render `AccountScreen` with a session and `setAuthLinkState({ kind: 'signedIn', adopted: 12, replaced: null })`: title `settings.accountData`, `account.emailConfirmed` and the adoption sentence present).
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx jest src/screens src/cloud src/theme` — PASS; typecheck, lint.
- [ ] **Step 5: Commit** `"Account & data says who is signed in and signs out; /account shows it once you are in (#163)"`

### Task 8: The hub

**Files:**
- Modify: `src/screens/SettingsScreen.tsx`, `src/screens/SettingsScreen.test.tsx`, `src/i18n/en.ts`, `src/i18n/cs.ts`, `src/theme/styles.ts`, `src/theme/pressableParity.test.ts`

**Interfaces:**
- Consumes: everything above.
- Produces: `SettingsScreen` — title; a guest: `AccountOfferCard` in `settingsAccountOffer` (kept, pick A); then `View`s in order: [*Account & data*] · [*Certifications*, *My gear*] · [*Preferences*] · [*About*] · [*Admin*, only when `useIsAdmin()`, pushes `/admin`]. No section heading. Hooks: `useAuthSession`, `useCertifications`, `useGearItems`, `useUnitSystem`, `useLanguagePreference`, `useIsAdmin` only.

- [ ] **Step 1: Write the hub tests** (the old `the admin section`, `the account offer`, `the sections a row belongs to`, `#5` and `in Czech` describes become these): `lists its rows in four groups, in this order, with no heading` (signed in and guest); `opens with the account card for a guest, and not signed in` ; `leaves a count out when the list could not be read` (cert and gear `error` set → no value, never `'0'`); `shows Admin last, to the admin alone`; `says it all in Czech`; `spends the device bottom inset on its scroll`.
- [ ] **Step 2: Run** — FAIL on order/headings.
- [ ] **Step 3: Implement** the order; delete the old *Account* and *Admin* sections and every style, helper and key nothing reads any more (`settings.account`, `openAccount`, `accountSection`, `locationSection`, `helpSection`, `settingsMarkedRow` if unused — `grep` each before deleting).
- [ ] **Step 4: Run** the full suite `npm test -- --ci`, `npm run typecheck`, `npm run lint` — PASS.
- [ ] **Step 5: Commit** `"Settings is a hub of pages (#163)"`

### Task 9: DESIGN.md, and a look on the simulator

**Files:**
- Modify: `DESIGN.md` (§3's Settings bullet; §0.6 the hub row; §10 a new entry: the hub (owner's call), account and data one page (owner's idea), the guest's card kept (pick A), the builder's calls — order, *Admin* last, pages over the tabs; M3n's sections for Location and Account superseded)

- [ ] **Step 1: Write the DESIGN.md changes** in the document's own register; no artifact links, no personal data.
- [ ] **Step 2: Simulator** (worktree Metro on 8082+, see memory `ponor-issue-sessions`): dark and light, English and Czech, a guest and signed in — the hub, every page, an export, an import, *Sign out* (dialog), *Start over* (dialog only, cancel), a mail link landing signed in (if a stand-in server is at hand; otherwise say so). Web: the hub, a page, *Admin* for the admin.
- [ ] **Step 3: Commit** `"DESIGN.md: Settings is a hub of pages (#163)"`, rebase on `main`, run the three checks again, open the PR with `Closes #163`.

## After the merge (not this branch)

Board b163 moves to page G after strip 21, and strip 21 is redrawn as built in the same move (the hub signed in and as a guest, *Account & data*, one more page), with its *Changed on purpose* list — the kit is `.superpowers/kept/issue-163/canvas`. #22 is not ticked: #163 has no milestone.

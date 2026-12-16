# Settings becomes a hub of pages (#163): design

2026-12-15 · the look is the owner's, approved on board b163 (pick A) and recorded in the issue. This file is how it gets built.

## Intent

Settings stops being one long scroll of eleven blocks. It becomes a short hub that leads to five pages, each holding one kind of thing: *Account & data*, *Certifications*, *My gear*, *Preferences* and *About* (and *Admin* for the admin on the web, as today). Nothing Settings does today is lost or harder to reach than one more press.

**Not here:** the version and build on *About* (#23), anything about where a sign-in lands (#152 settled it), the directories (#160), a two-pane hub on a wide window.

## Approaches

- **A · A screen per page (recommended).** `SettingsScreen` becomes the hub. Each page is its own screen and route, and takes from `SettingsScreen` (or `AccountScreen`) the state and handlers that only it uses. The hub then reads only what its rows say, and each page reads only what it shows: the location permission check runs on *Preferences*, the export and delete handlers on *Account & data*.
- **B · One screen, one section at a time.** `SettingsScreen` stays whole and takes a `page` parameter (the board's throwaway build did this). Smallest diff, but every page then mounts every hook of all six, and the 1,456-line file keeps growing with conditions instead of shrinking.

## Routes and screens

| Page | Route | Screen | Comes from |
|---|---|---|---|
| Hub | `/settings` (the tab, as today) | `SettingsScreen` | rewritten |
| Account & data | `/account-data` | `AccountDataScreen` (new) | `AccountScreen`'s signed-in branch + `SettingsScreen`'s export, import, delete |
| Preferences | `/preferences` | `PreferencesScreen` (new) | units, language, dives before Ponor, location access |
| Certifications | `/certifications` | `CertificationsScreen` (new) | the wallet section, `CertificationRow` |
| My gear | `/gear` (`app/gear/index.tsx`) | `GearScreen` (new) | the gear section, `GearRow`, the *Retired · N* fold |
| About | `/about` | `AboutScreen` (new) | the help section |

The pages are root-stack screens over the tabs, like `/account` and `/admin` today: no tab bar, *‹ Back* at the top (`back.any`), out through `backToSettings()`, whose fallback is already `/settings` for a cold deep link. The page's name is the title, in `settingsHeading`.

**`/account` stays the sign-in page and the landing of every mail link** (`AuthLinks`, the first-run card, the admin gate, a place's *sign in*). Only its signed-in branch changes: instead of drawing *Signed in as* and *Sign out* itself, it renders `AccountDataScreen`'s content. So a mail link's news (an address confirmed, dives adopted, a logbook replaced) is said on the page a signed-in diver knows as *Account & data*, and a diver who opens `/account` signed in finds that page, not a second one. The new-password form and the link states (working, refused) stay where they are.

## The hub (`SettingsScreen`)

Title *Settings*. A guest first sees `AccountOfferCard` in `settingsAccountOffer`, as today (#24 kept). Then rows in four groups, each group a `View` so the scroll's gap separates them and no heading is drawn:

1. *Account & data* — the address signed in (`rowValueMono`) or *Not signed in*
2. *Certifications* — the count · *My gear* — the count of items in use (`offeredGear`, retired not counted)
3. *Preferences* — `formatUnitSystem(units) · languageLabel(resolveLanguage(language))`
4. *About*
5. *Admin* — only where `useIsAdmin()` says so

A row is the hub's one new part, `SettingsHubRow`: `formField` + `formFieldRow`, the label in `settingsRowInk`, then the value and the page mark travelling together in `settingsValueEnd` (#5). A count or address is mono (§0.6, figures in mono); a missing value draws nothing, so the row has only its ›. The value ellipsizes at one line; the label never does. It announces `label, value` and opens its page with `router.push`.

The hub reads `useAuthSession`, `useCertifications`, `useGearItems`, `useUnitSystem`, `useLanguagePreference` and `useIsAdmin`, nothing else. A count that could not be read is left out, not drawn as 0.

## Account & data (`AccountDataScreen`)

- **Signed in:** a section *Account*: the *Signed in as* row (label and address, a read row in the form's geometry), the line under it today's account page carries (`account.signedInSub`), the mail link's news and the sign-out refusal where `AccountScreen` says them today, and *Sign out* as an `OutlinePill` (#5). Then *Data export*, *Data import* and *Delete*, moved from `SettingsScreen` as they are, with the delete note (`settings.destructiveNote`) unchanged: the export is still on the page above the two acts that delete (M3j).
- **A guest:** `AccountOfferCard` (opening `/account`), then *Data export* and *Data import*. No *Delete*, as today.
- **One `acting` for the page:** an export, an import, a deletion or a sign-out on its way turns its own ring and dims every other act, *Sign out* included (#153).
- The notices that outlive the session (a deletion ends it) keep their rule: the block that says them stays mounted.

## The other pages

- **Preferences:** `FormPage` for *Dives before Ponor*'s number pad (#154), then *Units*, *Language*, *Dives before Ponor* with its caption, and the *Location access* row with its caption. No *Location* heading: the row says *Location access*. The foreground re-read of the permission moves with it.
- **Certifications:** the rows, *+ Add a certification*, the unreadable sentence. No heading.
- **My gear:** the rows, *+ Add an item* (not while the list cannot be read), the *Retired · N* fold. No heading.
- **About:** the *Contact us* row (↗, `support@ponor.app`) and its caption. No heading.

The rows, pills, captions and their styles move with their sections. A style only the old Settings used and nothing uses after the move goes; nothing new is tokenised except what the hub row needs, if `settingsValueEnd` and the existing row styles do not cover it.

## Words (en / cs)

New: `settings.accountData` *Account & data* / *Účet a data* · `settings.preferences` *Preferences* / *Předvolby* · `settings.about` *About* / *O aplikaci* · `settings.notSignedIn` *Not signed in* / *Nepřihlášeno*. The admin row reads `settings.adminSection` (*Admin* / *Správa*). Keys only the old page used (`account`, `openAccount`, `accountSection`, `locationSection`, `helpSection`, the old account row's announcement) go if nothing reads them after the move. Each new row's announcement says what pressing does, as every row here does (`openAccount`'s shape).

## Tests

`SettingsScreen.test.tsx` (3,089 lines) is split with the code: each describe moves to the test file of the screen that now holds what it tests (export, import and delete to `AccountDataScreen.test.tsx`; the wallet and gear to their pages; units, language, dives before and location to `PreferencesScreen.test.tsx`; help to `AboutScreen.test.tsx`). `AccountScreen.test.tsx`'s signed-in tests point at the content it now renders. New tests: the hub's rows and values in both account states and both languages, a count that could not be read, the admin row, each row opening its page; `/account` signed in shows the *Account & data* content with a mail link's news. `pressableParity.test.ts`'s entries follow the rows to their new files.

## DESIGN.md

§3's Settings bullet becomes the hub and its pages. §0.6: the hub row. §10: a new entry for the hub (the owner's call), account and data on one page, the guest's card kept (pick A), the builder's calls (order, *Admin* last, sub-pages over the tabs); M3n's *a section of its own* for Location and Account is superseded. On merge: the board moves to page G after strip 21, and strip 21 is redrawn as built (the hub, a guest's hub, *Account & data*, one more page), with its *Changed on purpose* list.

## Checked

On the simulator, dark and light, English and Czech, a guest and signed in: every page, an export, an import, *Sign out*, *Start over* (dialog only), a mail link landing signed in. On the web: the hub and a page, and *Admin* for the admin.

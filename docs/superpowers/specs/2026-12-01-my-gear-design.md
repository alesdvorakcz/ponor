# My gear — design (issue #58)

The owner approved this on 2026-12-01 on the design canvas *Dive app design system*, page *Work in progress*,
board *My gear*, strips 1–5. He picked option B for the form and approved the twelve type drawings as drawn.
Issue #58's body records the same decisions for the public tracker. This file adds what a builder needs beyond them.

## Intent

The *Equipment* rows record whether a dive had a hood, gloves, boots, a torch and a camera. A year later a
yes for boots says almost nothing. What is worth keeping is **which of your own items** went on a dive: how
many dives a regulator has done, which torch flooded, what went on a trip.

So the diver names their items once, each with a type, and ticks the ones a dive took. The ticks carry to the
next dive like the rest of the group.

## Goals

- A diver can create, rename, retype, retire, restore and (when unused) delete their own gear items.
- A dive records which items it took. The form offers them as tiles, carried from the last dive with the return mark.
- The dive detail shows the items a dive took. Settings lists the items with how many dives each has been on.
- Items sync between devices like certifications and appear in both exports.
- `dives.equipment` is gone on the device and on the server, deliberately and by name.

## Non-goals

- Service dates and reminders.
- Per-item figures in Stats.
- Gear presets (#44 removed presets on purpose).
- Sharing gear between divers.
- Photos of items.
- Converting the old Yes/No answers into items.

## Anti-goals

- **The form gets heavier for a diver who does not care.** Skipping gear stays one closed group away (§1). An
  empty gear list never blocks a save.
- **An item vanishes from past dives.** A dive's history is the diver's record. Retiring keeps every past dive
  intact. Deleting is offered only when no dive holds the item.
- **A carried value looks like data when it is not.** A retired item never carries. An id the device cannot
  resolve never carries either, because it would ride along invisibly.
- **A sync from another client crashes a screen** (#65): a number, a `null`, a blank or an unknown id inside
  `gear` is skipped, not drawn and not thrown.

## Owner's calls (2026-12-01)

- **v1:** yes. Issue #58 is in the v1 milestone.
- **Old `equipment` values are dropped, not converted.** Converting would make one generic item per type
  (*Torch*), and renaming it later would rewrite dives that had a different torch. Converting would also have
  to run on the device for a guest's logbook, or it would duplicate items. The CSV export carries the column,
  so a copy can be kept before updating. Today the only data is the owner's.
- **Suit stays its own field.** The suit and its thickness are what divers compare across dives. A suit
  *item* says which suit.
- **Form layout: B.** One grid in type order with no headings. The type's drawing already says the type, and
  thirteen items fit in five rows. Option A, a heading per type, took eleven rows for the same items.

## Approaches considered (data)

1. **A JSON list of item ids on the dive row, `dives.gear`, kept the way `tanks` is.** Chosen. §10 already
   rules this way for data that belongs to one dive. It is never queried on its own, and sync stays whole-row
   and last-write-wins. Counting dives per item is a small `json_each` query.
2. **A join table `dive_gear`.** Rejected. It would be a seventh synced table with its own rows to tombstone
   and its own conflicts. Two devices editing one dive's gear would merge row by row while the rest of the
   dive is last-write-wins, which is the split §10 avoided for `tanks`.
3. **Item names copied onto the dive.** Rejected. A rename would not reach past dives, and two items with
   one name could not be told apart, so the question "which torch" is lost.

## Data

**Vocabulary** (`domain/types.ts`): `GEAR_TYPE_VALUES = ['regulator', 'bcd', 'computer', 'mask', 'fins', 'suit',
'hood', 'gloves', 'boots', 'torch', 'camera', 'other']`.
- The order is the form's order and Settings' order.
- Words in English: *Regulator, BCD / wing, Computer, Mask, Fins, Suit, Hood, Gloves, Boots, Torch, Camera, Other*.
- Words in Czech: *Automatika, Žaket / křídlo, Počítač, Maska, Ploutve, Oblek, Kukla, Rukavice, Boty, Svítilna,
  Fotoaparát, Jiné*.
- Stored as words with no enum and no CHECK (store-and-flag). A type this build does not know, or a `null`
  type, is kept and **drawn and sorted as `other`**.

**`gear_items`**: a new private synced table, mirroring `certifications` column for column in shape.
- **Device columns:** `id` (UUIDv7), `name` (text, nullable), `type` (text, nullable), `retired_at`
  (timestamp text, nullable), `created_at`, `updated_at`, `deleted_at`, `dirty`.
- **Server:** the same columns plus `user_id uuid not null references auth.users on delete cascade`, an
  `(user_id, updated_at)` index like certifications', RLS (enable, revoke all, grant select/insert/update,
  three own-row policies), and no DELETE grant.
- **Every column nullable** (§6's rule; a row from another client may carry any subset).
- The editor **refuses to author** an item with neither a name nor a type, the way `certificationRefusal`
  refuses an empty card.

**`dives.gear`:** JSON array of item ids, NOT NULL, default `'[]'`. It is `jsonb` on the server, decoded
through `jsonArray` like `tanks`/`features`, never null on `Dive`. It **replaces `dives.equipment`**, which is
dropped on both sides. Members are not checked.

**What the label says:**
- `gearLabel(item)`: the trimmed name, else the type's word, else *Item* (sync could deliver such a row).
- `compareGear`: type order (unknown and null types as `other`), then the label (locale-aware,
  case-insensitive), then `created_at`, then `id`.

**Resolving a dive's list:**
- A member resolves when it is a string that is the id of a live item on this device. Retired items do resolve.
- Every reader skips members that do not resolve. The readers are the detail, the form's tiles, the
  export's names and the counts.
- Every writer keeps them. That means the form's toggles and a save: toggling one id never rebuilds the list
  from the tiles (the `withEquipmentToken` rule).
- Pin this with a test on `[3, null, '', '<unknown id>']` in the detail, the form save, the carry-over and the
  CSV.

**Dive counts** come from live queries over `json_each(dives.gear)`, guarded so that a corrupt blob counts
nothing and throws nothing. There are two counts (my call after the builder check, following the app's rule
that a plan is not a dive done: §2.4, recent setups, buddy suggestions):

- **Dives:** live **logged** dives whose `gear` holds the id. Settings, *Used on N dives* and the retire note
  show this number.
- **Holders:** live dives of **any** status, so planned ones too, whose `gear` holds the id. The delete rule
  reads this number, so deleting can never orphan a plan's id.
- **An item only plans hold** (Dives 0, Holders > 0) reads *Used on 0 dives · on 1 planned dive* (plural
  forms) and offers *Retire item*, not *Delete item*. The board does not draw this state.

**Device migration** (`npm run db:generate`, then edit like `0009`/`0011`):
- create `gear_items`;
- `ALTER TABLE dives ADD gear text NOT NULL DEFAULT '[]'`;
- `ALTER TABLE dives DROP COLUMN equipment`.

Add a case to `db/migrationUpgrade.test.ts`: a dive holding `["torch"]` before, `'[]'` and no `equipment` column
after, and the table present.

## Server (edited in place, as #44 and #63 were)

- **File 2** (`…090100_schema.sql`): the `gear_items` table and index. In `dives`, `equipment` becomes `gear`.
- **File 3** (`…090200_rls.sql`): `gear_items`' RLS block, shaped like certifications'.
- **File 4** (`…090300_sync_rpcs.sql`):
  - `push_changes`: `gear_items` joins the allow-list, and gets its own block (`sync_reject_unknown_keys`,
    `jsonb_populate_recordset`, upsert, `sync_row`). The dives insert, coalesce and update lists swap
    `equipment` for `gear`.
  - `pull_changes`: returns `gear_items`.
- **File 5** (`…090500_catalogue_rpcs.sql`): only `delete_account`'s comment table and its table count change.
  The FK cascade already deletes the rows.
- **README:**
  - *Applying #58* is one paste inside `begin … commit`. It holds `create table if not exists public.gear_items …`
    and its index, file 3's `gear_items` block, then
    `alter table public.dives add column if not exists gear jsonb not null default '[]'::jsonb, drop column if exists equipment;`,
    then the whole of file 4.
  - The owner pastes it **before installing the build**. After the paste, a build from before #58 stops syncing.
    Its push still sends `equipment`, which `sync_reject_unknown_keys` refuses, and its pull expects a column
    the server no longer returns. The only such build is the owner's TestFlight build, so the paste and the
    new build ship together. Say so in the README, as *Applying #44* does.
  - Update the intro and status lines.
- **#63's paste is on the project.** The owner pasted *Applying #63* on 2026-11-30 with PR #90. The
  README's *Applied* section still says it is not, so correct that line too. File 4, pasted whole by
  *Applying #58*, already writes #63's columns.
- **Optional:** prove the paste on a throwaway Postgres (the #31 harness), on a fresh project and on the upgrade
  path, if the owner agrees.

## Sync and the device's lists

- `cloud/sync.ts`: `gear_items` joins `SYNCED_TABLES` as a private table with `tombstoneAll`, next to
  certifications.
- It also joins:
  - `usePendingChanges`;
  - `localLogbook` (wipe and adopt);
  - start over (`tombstonePersonalRows`);
  - the fake sync server;
  - every test that lists the tables (see the map in the plan).
- A repository `db/gearItems.ts` mirrors `db/certifications.ts`: create, get, list, update, softDelete, and
  the sync helpers. A hook `useGearItems` mirrors `useCertifications`.
- **Template:** `gear_presets` was a private `name` + JSON table wired through every one of these layers.
  `git show 8489cd0` removes it and shows the whole wiring.

## What the diver sees

**Dive form**, the *Equipment* group (strips 1–2):
- **Order in the group:** *Suit* tiles, *Thickness*, then **My gear**, then *Weights* and *Weighting*.
  *My gear* has the note *what you dived with* (cs *Moje výbava* / *co jste měli s sebou*).
- **The grid:** one grid of tiles, three per row, in `compareGear` order. Each tile is the type's drawing and
  `gearLabel`; a word wraps (§0.5: no `numberOfLines`). Multi-select. The control lists live items that are
  not retired.
  - **A retired item the dive already holds** is drawn **first**, selected, with a small *retired* caption
    (cs *vyřazeno*). Tapping it off removes it, and it is not offered again on this form.
- **The last tile, *Add item*** (cs *Přidat*): a dashed hairline border, a + in muted ink, no fill. It
  pushes the item page in *new* mode. On *Add item* the page creates the item and returns, and the form adds
  the new id to `gear`, selected and unmarked.
  - The return uses a token registry like `navigation/placePick.ts`, which is idempotent and safe across a
    reload.
  - The item stays in the diver's gear even if the dive is then cancelled.
- **With no live, unretired items:** one muted sentence and an outlined pill instead of the grid. The pill
  opens the same page.
  - en: *Your own regulator, computer, torch … Add them once, then tick what went on each dive.*,
    pill *+ Add your gear*.
  - cs: *Vaše automatika, počítač, svítilna … Přidejte je jednou a u každého ponoru jen označte, co jste měli
    s sebou.*, pill *+ Přidat výbavu*.
- **The group's open state:** a non-empty `gear` counts as data, as `equipment` did.
  - `CARRIED_WITHOUT_A_MARK` loses `equipment`. Gear's carried items are marked, so they count toward the
    *Carried from …* caption.
  - The group id stays `equipment`.

**Carry-over** (§2.1):
- `gear` carries the last dive's members that resolve to a live, **unretired** item, in the last dive's order.
  `carryOverFrom` therefore needs the live unretired ids. The form computes carry-over once both the last dive
  and the gear list have resolved.
- **The mark:**
  - A tile wears #63's return mark (top-right, 12) while it is selected **and** was carried.
  - Tapping it off clears it, which is how a carried member is cleared. Its hint says *Clear carried
    <label>*.
  - Adding another tile does not disturb the marks on the others.
  - The `gear` carried path drops once no carried member is still selected.

**Dive detail** (strip 3):
- *Equipment & people* opens with the dive's resolved items as `ConditionTiles`: the drawing and `gearLabel`,
  no caption, in `compareGear` order. Retired items are drawn like any other.
- Weights, weighting, buddy and guide follow as rows. The `equipment` row goes. The cluster shows when it has a
  tile or a row.

**Settings** (strip 4): a **My gear** section right after *Certifications*, built the same way.
- **One row per live, unretired item:** the drawing at 28, `gearLabel` in ink 15, and under it in mono 12
  muted *<type word> · <N> dives*, with plural forms (cs *ponor / ponory / ponorů*).
- **Then *Add an item*** (cs *Přidat kus výbavy*).
- **Then, only when any exist, *Retired · n*** with a chevron. It folds on tap, in screen state only. Open, it
  lists the retired items in muted ink.
- **A row opens the item page** in edit mode. The section shows the same read-failure line certifications
  shows.

**Item page** (`/gear/new`, `/gear/[id]`), shaped like `CertificationScreen`:
- *‹ Cancel*, then the heading *New item* or *Edit item* (cs *Nový kus výbavy* / *Upravit kus výbavy*).
- A *Name* text row, then *Type* as the twelve tiles, single choice, nothing preselected on a new item.
  The type's drawing in every tile.
- **The footer is *Add item* or *Save item*.** A save that would leave neither a name nor a type is refused
  with a note.
- **On an existing item, under the tiles:**
  - **In use (N > 0), not retired:** a mono line *Used on N dives*, then *Retire item* with the note *It leaves
    the dive form, and stays on the N dives it went on.*
  - **Retired:** a mono line *Retired <date> · on N dives — the dive form no longer offers it.*, then *Put back
    in use*.
  - **N = 0:** *Delete item* with the note *No dive has it, so it can go entirely.* It is confirmed the way a
    certification's delete is. A retired, unused item shows both actions.
- **Retire and Put back** take effect at once, together with any edit typed on the page, and return to
  Settings. Delete soft-deletes (`deleted_at`) after the confirmation.
- **The delete rule reads the count when the button is pressed.** If another device has since put the item on
  a dive, that dive keeps an id that no longer resolves, which is skipped (above).

## Icons

- Add the twelve drawings to `components/icons/conditionIconData.ts` as `gear.regulator` … `gear.other`,
  and extend its name union.
- The data is the board's, already in this file's JSON format in `gear58.json`. That file lives at
  `.superpowers/kept/issue-58/canvas/` in the main checkout, git-ignored, from the generator kept out of the repo:
  - *new:* regulator, bcd, computer, mask, fins, other;
  - *from #6's dropped category:* hood, gloves, boots, torch, camera;
  - *the settled `suit.wet`:* suit. Reuse it by reference rather than copying it.
- A `gearIcon(type)` helper maps any type to its drawing, and an unknown or `null` type to `gear.other`.

## Exports and import

- **CSV:** the `equipment` column becomes `gear`, in the same position. Its cell is the resolved items'
  labels in `compareGear` order, joined with `; `.
- **JSON:** `EXPORT_VERSION` 2 → 3. It writes `gearItems` (every live item, retired ones included, without
  the dirty flag), and dives carry `gear` ids.
- **Dive-computer import** writes `gear: []`.

## Words (en + cs)

- **Three Settings strings that list what the logbook holds now name gear** (my call: two of them are
  irreversible confirmations and must not understate what they delete; the owner checks the wording on the PR):
  - `settings.exportContents`:
    - en: *Your dives, certifications, gear, and the sites and centres you added.*
    - cs: *Vaše ponory, certifikace, výbava a lokality a centra, která jste přidali.*
  - `settings.startOverBody`:
    - en: *Every dive, certification and item of gear is deleted — …*
    - cs: *Každý ponor, certifikace i kus výbavy se smažou — …*
  - `settings.deleteAccountBody`: *— dives, certifications, gear —* / *— ponory, certifikace, výbava —*
- **Strings the board does not draw** follow the certification screen's wording: the refusal note, the delete
  confirmation, and the singular and other plural forms.

- **Removed:** `vocabulary.equipment.*` and `field.equipment`.
- **Added:**
  - `vocabulary.gearType.*` (12);
  - the field, its note, the add tile, the empty sentence and pill, and the *retired* caption;
  - the item page's strings;
  - the Settings section, add row, *Retired* fold and the dive count plural.
- Every string is on the board. The `i18n/index.test.ts` sweep keeps both languages in step.

## DESIGN.md (same PR)

- **§0.6:** the add tile (dashed hairline, + in muted ink, no fill) and the Settings gear row.
- **§2.1:** the carried list says *your gear items (not retired ones)* where it said *equipment (…)*.
- **§3:** the Settings section.
- **§6:** `dives.gear` replaces `equipment`, and `gear_items` joins *Other tables*.
- **§7:** the synced tables.
- **§9:** #58 done.
- **§10 entries:**
  - old values dropped, not converted;
  - Suit stays;
  - a list of ids on the dive, not a join table and not names;
  - retire versus delete, with delete only when unused;
  - B over A;
  - the mask drawn with its strap so it is not Visibility's;
  - unknown or null type drawn as *other*;
  - carry-over leaves out retired and unresolved ids.
- **Root `README.md`:** its line about equipment.

## Left to the builder

- Where `gearLabel`, `compareGear`, the resolver and the count query live (domain versus db). Follow the
  certifications split.
- **Tile spacing.** The board's tiles are 96 tall to fit two lines. The app's tiles have `minHeight: 88` and
  grow. Keep rows even, as `ChoiceGrid` does.
- **The token registry.** Generalise `placePick` or add a small `gearPick`, whichever reads better.
- **VoiceOver strings for the tiles:** selected, carried and retired state, in the existing tile idiom.
- **Whether the Settings fold remembers its state.** Default: it does not.

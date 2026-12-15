# A card that doesn't expire (#144): design

2026-12-15 · the look is the owner's, picked on board b144 (A · A) and recorded in the issue. This file is how it gets built.

## Intent

A diver can say that a card does not expire, and Ponor keeps that apart from a card whose expiry nobody entered. Today both are an empty `expires_on`, and both read *Doesn't expire*. After this, *Doesn't expire* is a value the diver sets, and an empty *Expires* reads *Not set* like every other empty field (#5).

**Not here:** reminders or a nudge about an expiry (§0.1: a fact, never a nudge), guessing which saved cards do not expire, and any change to the CSV export (it has no cards).

## Approaches

**The page (pick 1).** A, taken: *Expires* stays one row, and while it is empty a pill *Doesn't expire* sits under it. B, not taken: a *Validity* choice of two chips (*Until a date* · *Doesn't expire*) with the date row under it. It spends two rows and a new word on one value, and a card with a date takes two presses.

**Cards saved before #144 (pick 2).** A, taken: they read *Not set*, and the owner marks his own cards once. B, not taken: they read *Doesn't expire*, which states something nobody entered.

**How it is stored (the builder's call, shown on the board).**
- **A boolean `never_expires` beside `expires_on` (chosen).** It is one column on each side, and the date column keeps its meaning. A build from before #144 still syncs the date.
- *One `expiry` state column* (`none` · `date` · `never`) beside the date. It is a third spelling of what the date column already says, and a vocabulary the server would have to police.
- *A far-future sentinel date.* It reads as a real date everywhere a date is read: Stats, the export, an old build's Settings row (*expires 31 Dec 9999*).

## The parts

**Stored.** `never_expires` is NOT NULL, default false, on both sides, and **never true beside a date: wherever the two arrive together, the date wins.**
- *Phone:* a column in `certifications` (`integer`, `mode: 'boolean'`) and migration `0022` from `drizzle-kit generate`. `Certification.neverExpires: boolean`. The repository's one write path (`db/certifications.ts`) clears the flag when a date is written beside it.
- *Server:* file 2 declares the column, and file 4's `push_changes` writes it as `coalesce(incoming.never_expires, false) and incoming.expires_on is null`, in the insert and in the update. A push from a build before #144 leaves the key out, so the merge over the held row keeps the server's value (#91). If that build writes a date on such a card, the date wins and the flag goes, so an old build can never leave both set. `pull_changes` renders the row with `to_jsonb` and needs nothing.
- *Sync:* `toWireRow` / `fromWireRow` carry the column with no new code. `fromWireRow` refuses a response without it, so the server paste goes in **before the merge**: ponor.app goes out from `main` at the merge, and the phone build comes later.
- *`fakeSyncServer`* keeps the same date-wins rule. `schemaParity` and `syncRpcParity` hold the two sides together.
- *Export:* the JSON's certifications carry `neverExpires` from the row. `EXPORT_VERSION` goes to 5, because in a file of version 4 or lower an empty `expiresOn` could mean either state.
- *`supabase/README.md`:* an *Applying #144* section. In one `begin … commit` it holds `alter table public.certifications add column if not exists never_expires boolean not null default false;` and the whole of file 4. It is pasted before the merge, and it can be pasted again. Two runs are not logged in *Applied* yet; they get their lines in the same change (below).

**Domain** (`domain/certifications.ts`).
- `CertificationFields` gains `neverExpires`.
- The empty-card refusal counts `neverExpires: true` as content, the way a lone date counts today (builder's call).
- `certificationExpiry` stays a question about a date.
- The comment saying "a null column means *this card does not expire*" is rewritten.

**The certification's page** (`CertificationScreen`).
- The draft holds `neverExpires` next to `expiresOn`, and the discard guard compares it.
- *Empty, not marked:* the row reads *Not set*, `DateTimeField`'s own empty word (the `neverExpires` placeholder override goes). Under the row an `OutlinePill` *Doesn't expire* sits in a `PillRow`, above *Delete certification*.
- *Pressing the pill* sets the flag and empties the date. The row then shows *Doesn't expire* as a value: ink, sans, with the field's ×, which clears the flag. The pill goes.
- *Pressing the row* opens the date picker as today, and a picked date clears the flag.
- *A card with a date* has no pill.
- `DateTimeField` (native and web) gains `stated?: string`: a value that is words rather than a date, drawn in the value's place with the ×. A screen reader hears *Expires, Doesn't expire*.
- *On the web* a date input cannot show words, so while the value is *Doesn't expire* the words stand in the input's place, and a date is picked after ×. This is checked in the browser.

**Settings** (`formatCertificationSummary`). A card that does not expire says *doesn't expire* where a dated card says *expires …*. A card with nothing entered says nothing about expiry, as today. No colour and no mark.

**Words.**

| Key | English | Czech |
|---|---|---|
| `certification.neverExpires` (the pill and the value, unchanged) | *Doesn't expire* | *Nevyprší* |
| `certification.noExpiry` (new, the Settings row) | *doesn't expire* | *nevyprší* |

**Existing rows.** The column's default is false, so every card saved before #144 reads *Not set*. Nothing else touches them.

## What holds it

- **Repository:** the flag stored and read back, a date clearing it, and an old row reading false.
- **Domain:** the refusal with only the flag; `certificationExpiry` unchanged.
- **Sync:** the push and pull round trip, with a row from before #144 pulled as false.
- **Fake server:**
  - a push that leaves the key out keeps the held flag;
  - a pushed date beside a held flag clears it.
- **Parity:** both parity tests.
- **Export:** `neverExpires` in the JSON, and version 5.
- **Page:**
  - an empty row reads *Not set*, with the pill;
  - the pill puts *Doesn't expire* in the row and goes;
  - × brings back *Not set* and the pill;
  - a picked date replaces the words;
  - a card with a date has no pill;
  - leaving after any of these asks to discard;
  - what is saved is what the row showed.
- **Settings:** the three summaries, in English and Czech.
- **On the simulator and in the browser:** dark and light, English and Czech, and a large text size.

## Records

**DESIGN.md**
- §0.6: the *Not set* rule loses its *Expires* exception, and *Doesn't expire* becomes a value set by a pill.
- §6: `certifications` gains `never_expires` and the date-wins rule.
- §10: the two picks, the storage call with the two options it beat, date-wins, and export version 5.

**supabase/README.md**
- *Applying #144*.
- In *Applied*: the twentieth run (#14's *Applying #14*, 2026-12-13, pasted before its merge) and #176's *Magic link* template (2026-12-13), the two runs whose lines are still owed. This happens after the owner confirms what went up.

**Before the merge:** the owner pastes *Applying #144*, and his run is logged in *Applied* in the same PR.

**After the merge**
- Board b144 moves to page G beside strip 21 (Settings), and the strip is redrawn as built. The certification page gets its first as-built frames from the same render.
- #22 is ticked.

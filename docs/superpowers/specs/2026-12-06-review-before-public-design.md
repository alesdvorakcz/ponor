# New places checked before they go public (#54) — design

Issue #54. The owner approved the canvas board `b54` (page *Work in progress*, strips 1, 2, 2b, 3–9) on 2026-12-06,
and strips 3b, 3c and 3d on 2026-12-07. The issue body records the rules (rewritten 2026-12-01) and, under
*Decided on the design board*, the picks and calls. After the builder check the owner made these calls:

- a suggestion made without signal waits on the phone and goes with the next sync (strip 5b);
- the catalogue import files its disagreements as suggestions here, in #54;
- **a guest does not choose**: every place a guest creates is *Only me* (strip 3b);
- **an *Only yours* place shares from its page**: a button in its card, which says what sharing gives, and a
  confirmation sheet (strip 3c, pick B, card text A);
- **a place we did not add** says we looked at it and chose not to add it, has no share button (it goes back
  to review only through Edit's chips, unexplained), and shows the admin's note when he wrote one (strip 3d,
  pick A);
- sharing several places at once is #126, after the release. This document is what a builder plans from. Where the issue's rules and the board's
decisions disagree, the board's decisions win. Where this document makes a call of its own, it says so
(*my call*), and the owner may still correct it.

## Intent

Today a new site or centre is public the moment it reaches the server, and nothing about a place can be
changed in the app once it exists. That means three things:

- a test place called *Test* reaches every phone's catalogue;
- a fact left empty stays empty;
- a mistake stays a mistake.

This issue changes all three:

- **New places go through review.** A new place stays its creator's own until the admin approves it, and the
  creator can change anything about it until then. A diver can also keep a place to themselves for good.
- **Public places take corrections.** Once a place is public, it is locked; everyone, its creator included,
  suggests corrections that the admin applies.
- **Trusted divers skip the review.** Their places are public at once.
- **A shared place needs a position.** Without one it is of no use to anyone else (owner, 2026-12-06).

Both catalogue tables are in scope (sites and centres). The work runs on the server and the phone together.

## Goals

- **Sharing on the form.** The *Who sees it* chips (*Everyone* / *Only me*) on New dive site and New dive
  centre, with the line under them telling each diver the truth: a diver, a trusted diver, or *Only me*. A
  guest gets no chips: every place a guest creates is *Only me*.
- **Position before sharing.** Save stays quiet while *Everyone* is chosen and there is no position.
- **The place page while the place is yours.** A card under the name says the state (*In review* / *Only
  yours* / *Not added to the community*), and *Edit* sits in the top row. *Only yours* carries *Share with
  the community*, which asks first in a sheet. *Not added* shows the admin's note, if he wrote one.
- **Edit.** An edit mode of the New place page. The same chips carry sharing: they take a place out of
  review, share it later, or share a rejected place again.
- **Suggest a correction** on a public place's page. The note comes first, a changed field shows what it
  was (*was …*), and the page has two more states: nothing to send, and sent. *Send* never needs signal:
  the suggestion waits on the phone and goes with the next sync (owner, 2026-12-06).
- **Guests.** A guest sees *Suggest a correction* and *Share with the community*, and pressing either offers
  *Sign in or create an account*.
- **Lists.** The meta words *in review* / *only yours* in the picker, the Sites and Centres directories and
  the map's card.
- **Account deletion.** Places in review stay in the admin's queue. Every other place only you see goes
  with the account. The alert's sentence changes to say so.
- **Server.** The review states, the visibility rules, a push that reads the row's status as a wish and
  turns a late edit into a suggestion, suggestions for centres, trusted divers, and the admin functions
  `approve`, `reject`, `merge`, `apply` and `reject_edit`. All of it ships as an *Applying #54* section.
- **The catalogue import files its disagreements.** A field both the community and a source changed, and an
  OpenStreetMap change under a value research set, become suggestions in the queue instead of a list the
  owner reads on every run (owner, 2026-12-06: in #54).
- **Tests.** RLS tests on a throwaway Postgres. Jest tests for the app, the parity checks and the fake sync
  server. A check on the iPhone simulator, dark and light, en and cs.
- **DESIGN.md.** §2.3, §5, §6, §7, §8 and §10 updated in the same PR.

## Non-goals

- **The admin area** (#56). Until it exists, the admin works in Studio with the functions below. The admin
  never edits a place in the app (owner, 2026-12-06): the admin files a suggestion like anyone and runs
  `apply`.
- **A diver's own version of a shared place** (#55).
- **Sharing a place in review with a buddy** (§9's shelf). Two divers at one new place add it twice, and
  the admin merges the two. The issue accepts that cost.
- **Any message about the review outcome** (owner, 2026-12-06). The page and its meta word simply change.
- **Edit history** (the issue).
- **Suggestions for a site's researched detail** (#93 left them to this queue). Here the queue takes the
  form's facts. The researched texts are not suggestible fields, though a note can still talk about them.

## Anti-goals

- **A diver's sync must never fail because of review.** A late edit, a stale status or a place the
  server has changed meanwhile is answered with the server's row, never refused (§7, the issue's rule).
- **Nobody else ever receives a place that was never public.** That holds for pulls, searches, the guest
  download, the duplicate check and any REST read. It holds even after a merge or a rejection.
- **The phone never knows who the admin is.** It learns one thing about the diver: whether they are trusted.
- **No second copy of a rule.** One server function decides what status a pushed place gets. One client
  module decides what the page and lists say about a place's state.

## Approaches considered

The owner decided the look on the board and handed me the build. These are my calls.

1. **Where the review state lives.**
   - **A (chosen):** on the place rows themselves. `status` gains `pending` and `private` (the issue's own
     data line), and two server-authored stamps are added: `approved_at` and `rejected_at`. Pulls, RLS
     and search keep working on one row per place.
   - **B:** a separate `place_reviews` table. Every policy, pull, search and the guest download would
     have to join it, and a missed join would leak a private place. Rejected.
2. **How the phone says "share" or "keep it".**
   - **A (chosen):** the row's own `status`, which the push already sends with every row (it is ignored
     today). A server trigger reads it as a wish and decides the real status. Builds ≤ 16 send `active`,
     which reads as "share", the behaviour those divers had.
   - **B:** a separate `share_place` call. That needs signal, so a place created offline could not carry
     the choice. It is also a second write path for one row. Rejected.
3. **A late edit to a public place.**
   - **A (chosen):** `push_changes` sets apart pushed rows whose held copy is public, files the changed
     fields as a suggestion, and answers with the held row. That clears the dirty flag, and the phone takes
     the server's copy.
   - **B:** a trigger that files the suggestion and returns `NULL` to skip the update. The upsert then
     returns no row, the flag stays set, and every retry files another suggestion. Rejected.
4. **How a suggestion waits for signal** (the owner chose to queue it, 2026-12-06).
   - **A (chosen):** a local-only table, sent by the sync cycle through the suggest functions, each row
     with its own id so a resend files nothing twice. The suggest functions stay the one way a suggestion
     reaches the server, for divers and for late edits alike.
   - **B:** a synced table that `push_changes` carries. It would make suggestions a §7 table with
     `updated_at`, tombstones and a pull side that nothing needs, and it would put more into the push that
     #125 is reshaping. Rejected.

## The rules, end to end

### States of a place

| Server state | Who sees it | Who changes it | The page says | Meta word |
|---|---|---|---|---|
| `pending`, `approved_at` null | its creator | its creator, every field | *In review* card · *Edit* | *in review* |
| `private`, `rejected_at` null | its creator | its creator | *Only yours* card with *Share with the community* · *Edit* | *only yours* |
| `private`, `rejected_at` set | its creator | its creator | *Not added to the community* card, the admin's note if any, no button · *Edit* | *only yours* |
| `active` (public) | everyone, guests too | nobody: suggestions only | no card · *Suggest a correction* | as today |
| `merged` / `hidden` | everyone if it was ever public (`approved_at` set), otherwise its creator only | the admin | as today (not found / hidden) | — |

On the phone, a guest's own places are never pushed. **Every place a guest creates is `private`** (strip 3b):
the guest's form has no choice. At the first sign-in it goes up with the logbook as that diver's, still
only theirs, and they share it from its page. *My call:* a guest place made on a build before this one has
the local status `active`, and the server reads that as *share*, which is what that build told the guest
(*it joins the community map when you sign in*). A signed-in diver's place saved without signal reads
*In review* or *Only yours* before its push, as it will after.

### What decides a pushed place's status (one function, `place_review_status`)

The input is the stored row (if any), the pushed `status` (the wish), the pusher, whether they are trusted,
and whether the row has a position.

- **The wish.** `private` means keep it. Every other value means share: `pending`, `active` from builds
  ≤ 16, or a word the server does not know.
- **A new row, or one held as `pending` or `private` by its creator:**
  - keep it → `private`;
  - share it, but no position → `private` (the 2026-12-06 rule, enforced for old builds too);
  - share it, `rejected_at` set → `pending`, **trusted or not** *(my call: a trusted diver re-sharing a
    place the admin rejected does not overrule the rejection; the issue sends a rejected place "to review")*;
  - share it, trusted → `active` with `approved_at = now()`;
  - share it, otherwise → `pending`.
  - `rejected_at` is kept as it is, so a re-shared place shows the admin it was rejected once.
- **A row held as public (`approved_at` set), or held as `merged` or `hidden`:** never updated by a push.
  See *Late edits* below.

The trigger runs only for a client's write (`current_user` is `authenticated`). The admin's functions,
Studio and the import write as the owner and pass straight through. The trigger is also what keeps a direct
REST write honest, since `status` gets a column grant for the push to send it (below).

### Late edits

`push_changes` splits the incoming `dive_sites` and `dive_centers` rows into two groups before the upserts.

- **Held public** (the held row has `approved_at` set or is `merged`/`hidden`): the suggestible fields
  that differ from the held row become one suggestion (`site_edits` or `center_edits`). It has
  `note = null` and `origin = 'late edit'` *(my call: a word the admin's queue can show)*, and it is filed
  only if something differs. A tombstone or a status-only change files nothing. The held row goes back in
  the response, so the flag clears and the phone takes the server's copy.
- **Everything else** goes through the upserts as today.

The RLS UPDATE policy also refuses a public row, as a second guard. It is not the mechanism: the push never
sends such a row to the upsert. This covers a pusher who is not the creator too: an edit to someone else's
public place becomes a suggestion instead of the whole-push failure that file 4's header warns about today.

A row the pusher cannot see at all (someone else's private place, which in practice happens only with a
forged id) is left out of the response and filed nowhere *(my call)*. The push succeeds. That one row stays
dirty, which is §7's existing behaviour for a row the server did not take.

**The phone must take the held row, whatever the clocks say.** The answer is applied today through
`applyPulledRows`, which writes a row only when its `updated_at` is newer than the local one
(`src/db/dirty.ts`). A held public row is usually older than the phone's late edit, so the phone would keep
its edit, now clean, and its stale *Edit*, and each further edit would file another suggestion. So the push
changes on the client too: **for every row a push's answer acknowledges, and whose flag that push just
cleared, the answer is written over the local row regardless of `updated_at`**. A row edited again
meanwhile is still dirty and is left alone, as today. A push's answer is the server's row after that push,
so it is the newest copy there is. The builder fits this into #125's batched flag-clearing.

**A late edit's diff can include reverts** *(my call)*. The phone sends its whole row, so a field the server
changed after the phone's copy (for instance a description research wrote at approval) shows up as
"differs" and is proposed back. Late edits are rare: they need an offline edit of a place in review that
lands after its approval. The queue shows the proposed value beside the current one and marks the
suggestion `late edit`, and `apply_place_edit` takes the admin's own `fields`, so he applies only what
makes sense. Keeping a base copy on the phone to send a true diff would change the client and the push
for a rare case.

### Visibility (RLS and every read)

- **Signed in:** `SELECT` is `approved_at is not null or created_by = auth.uid()`. This replaces today's
  `using (true)`. Merged, hidden and tombstoned rows still reach every phone that may hold them, which is
  why the predicate keys on `approved_at` and not on `status`.
- **Guest (`anon`):** `approved_at is not null`.
- **`UPDATE` for the creator:** `created_by = auth.uid() and approved_at is null and status in ('pending',
  'private')`, with the same `with check` on `created_by`. A public place is locked, including for its
  creator and including after the creator is trusted.
- **`search_sites`, `search_centers` and `similar_sites`** run as the caller (`security invoker`), so RLS
  already narrows them. Their explicit `status = 'active'` becomes `status in ('active', 'pending',
  'private')`, so a diver's own place in review is found and counts in their own duplicate check. Nobody
  else's is.
- **`pull_changes` and `pull_catalogue`** need no change of their own. They read through RLS. The builder
  confirms that their page order is unaffected and that the `(updated_at, id)` index still serves them.
- **`site_details` (file 9)** is `security definer` and granted to `anon`, so RLS does not narrow it. It
  returns a site's researched detail by id, and research can reach a place while it is in review (#92). It
  gains the same test: nothing for a site that is not public (`approved_at` null) unless the caller is its
  creator.
- **Every new table, view and function is revoked from `anon` and `authenticated` by name.** On Supabase,
  new objects in `public` get those roles' privileges through the project's default privileges, and
  `revoke … from public` does not remove them (#60 is still open). A view also runs as its owner and
  bypasses RLS. So `review_queue`, `contributors`, `review_settings` and the admin functions get explicit
  revokes, and `review_queue` is created `with (security_invoker = true)` as a second guard. Then grants
  are made where something is meant for a client: `my_standing`, `suggest_center_edit`, and
  `center_edits`' select and insert.

### Trusted divers

- **Storage.** A new table `public.contributors (user_id uuid primary key references auth.users on delete
  cascade, trusted boolean, note text, created_at, updated_at)`. The admin sets `trusted` in Studio. RLS is
  on, everything is revoked, and there is no policy for client roles.
- **The rule.** `trusted` has three values *(my call: the admin can take trust away, which matters once
  moderation (#57) exists)*:
  - `true`: trusted, whatever the count;
  - `false`: never trusted, whatever the count;
  - `null`, or no row: trusted when at least *N* of the diver's places (sites and centres together) were
    approved through review.

  `public.is_trusted(uid)` is that rule.
  "Approved through review" means `approved_at` is set and `approved_by_review` is true. *N* comes from
  `public.review_settings` (a one-row table, `trusted_after_approvals integer not null default 3`), which
  the admin edits in Studio.
- **What counts.** Only approvals count (owner, 2026-12-06). A merge is not an approval, and a trusted
  diver's own instant-public places do not count, which changes nothing since they are trusted already.
  `approved_by_review boolean not null default false` is a server-authored column on both tables. *My
  call:* it lets the count tell a reviewed approval from an instant one or an import.
- **What the phone learns.** `my_standing()` (`security definer`, granted to `authenticated` only) returns
  `{ "trusted": true | false }` and nothing more. The phone asks for it on each sync and keeps the answer
  in the local settings table. Offline, or never asked, it uses the last answer, and with none it assumes
  *not trusted*. The worst case is that a trusted diver reads "checked before others see it" once.

### Admin functions (Studio, until #56)

Each is `security definer`. `execute` is revoked from `public`, `anon` and `authenticated`, so only the
owner (Studio) can run them. No admin marker in the database is needed until #56 has to call them as a
signed-in user. That departs from the issue's "the admin is marked in the database"; the departure follows
from the owner's no-in-app-editing call, and §10 records it.

- **`approve_place(kind, id)`:** `pending` → `active`, `approved_at = now()`, `approved_by_review = true`,
  `rejection_note = null`, `updated_at = now()`. It refuses a place with no position, or one that is not
  `pending`. Clearing the note matters: a public row reaches every phone, and the note was for its creator.
- **`reject_place(kind, id, note text default null)`:** `pending` → `private`, `rejected_at = now()`,
  `rejection_note = note`, `updated_at = now()` (strip 3d, pick A). The note is one or two sentences in
  the language the diver wrote the place in; it refuses one over 500 characters *(my call)*. A later
  rejection replaces it. If the place has no creator (the account was deleted while it waited), it is
  **erased** (below). Nobody holds it, so nothing of it should stay readable.
- **`apply_place_edit(kind, edit_id, fields jsonb default null)`:** writes the suggestion's fields (or the
  admin's own `fields`, so a note-only suggestion can be acted on), stamps `updated_at`, and marks the edit
  `applied`. It refuses to remove a position.
- **`reject_place_edit(kind, edit_id)`:** marks the edit `rejected` and touches no place row.
- **`merge_place(kind, id, into)`** *(my call: a fifth function)*: sets `status = 'merged'`,
  `merged_into = into` and stamps `updated_at`. It **refuses a survivor that is not public**. Two divers
  who added the same new place can only both follow a merge into a place every phone receives. So the
  admin approves one of the two, then merges the other into it. Merging does not approve the merged row,
  so it does not count toward trust. This replaces today's hand edit in Studio, which had to remember to
  stamp `updated_at`.

`kind` is `'site' | 'centre'`. *My call:* one function per action with a `kind` argument rather than ten
functions; the builder may split them if the parity tests read better that way.

**Erasing a place** (for `reject_place` on a place with no creator, and for `delete_account`) is done in
place, never as a hard delete *(my call: the hard delete would hit foreign keys)*. Today `site_edits.site_id`
(kept on purpose as a guard against hard deletes), the three research tables of file 9 and `merged_into`
all point at a place, with no `on delete` action. A place in review can have research rows (#92). So
erasing a place takes three steps:

1. delete its research rows (`dive_site_details`, `dive_site_facts`, `dive_site_review_notes`) and its
   duplicate suspicions;
2. leave its suggestions (there are none: suggestions are filed on public places only);
3. tombstone the row with every fact and name cleared (`deleted_at = now()`, every content column null or
   `'[]'`), keeping only the id, the stamps and the status.

The row is never visible to anyone (no creator, `approved_at` null), and nothing of what the diver wrote
remains.

A Studio view, `public.review_queue` (owner-only, no grants), lists the following *(my call: it is what the
admin works from until #56)*:

- pending places, oldest first, each with its creator's approved count, whether it was `rejected_at`
  before, and the nearest places within 2 km, pending ones included;
- open suggestions, with the place's current values beside the proposed ones.

### Suggestions for centres

The tables mirror the site ones: `public.center_edits` and `public.suggest_center_edit(p_center_id,
p_fields, p_note)`. Their RLS (select and insert own), grants and allow-list mirror the site versions. The
allow-list is the centre fields the push writes, minus the server-authored columns.

Both suggest functions change in the same way:

- they refuse `latitude`/`longitude` set to null (a suggestion may move a public place but never remove its
  position);
- they accept the public places only (`approved_at` set, status `active`);
- **they take the phone's id for the suggestion** (`p_id uuid`, a UUIDv7 the phone made when the diver
  pressed *Send*). The insert is `on conflict (id) do nothing`, and the function answers that id either way.
  A send whose answer was lost on the way is sent again by the next sync and files nothing twice. This is
  needed because suggestions are now queued on the phone (below);
- **a place merged since the diver wrote the suggestion** files it on the survivor instead *(my call)*: a
  suggestion that waited for signal can arrive after the admin merged the place, and the survivor is the
  place the diver now sees. One hop of `merged_into`, which is all a merge makes, since `merge_place` refuses
  a survivor that is not public.

The old signature goes (`drop function`, then the new one with its grants): no build calls it, because the
app has no suggest page before this one.

Both edit tables gain `origin text`: `null` for a diver's suggestion, `'late edit'` from the push, `'import'`
from the catalogue import (below).

### Account deletion (pick B)

`delete_account` changes as follows:

1. Before deleting the user, it collects the caller's places with `approved_at is null and status <>
   'pending'`: never shared, taken back, or rejected.
2. It deletes `auth.users` as today, so dives cascade and `created_by` becomes null on everything else.
3. It then **erases** the collected rows, as described under the admin functions. Nobody else ever saw
   them, and the diver's own dives that pointed at them are already gone.

Places in review stay, without a creator, in the queue. `dive_sites_kept` and `dive_centers_kept` count
what stays (public and in review).

*Start over* keeps the account and every place, as today.

### Existing places at the paste (the owner's call, prepared)

The *Applying* section adds the columns with defaults (`approved_at` null, `approved_by_review` false,
`rejected_at` null) and then runs these statements *(my call; every place ends in a state the table above
has)*:

- every `merged` or `hidden` place: `approved_at = created_at` (each was public, and other phones must keep
  receiving its merge or hiding), status unchanged;
- every `active` place with `source = 'osm'`: `approved_at = created_at`;
- every other `active` place with a position: `approved_at = created_at` **unless the owner removes it from
  the list**. A query in the section lists them (name, creator, created) for him to read first. A place he
  removes becomes `pending` and waits in his queue;
- every `active` place still without `approved_at` and without a position: `status = 'private'`.

Each statement stamps `updated_at = now()` where it changes something a phone shows, so creators' phones
pull the change. A place that stops being public
stays on other phones that already hold it (a pull never tells them). These are test places, and the owner
accepts that or deletes them in Studio. The section says this.

### The catalogue import and reset

`scripts/catalogue/` writes as the owner, so the trigger leaves it alone, but it still has to set the new
columns itself.

- **The import's insert** (`db.mjs`) writes `approved_at = now()`, with `approved_by_review` left false.
  The issue says imported places are approved on import, and without the stamp every place imported after
  the paste would be invisible.
- **The reset** restores `approved_at` with `status`. It adds `center_edits` (and any other new table that
  points at a place) to its delete list, beside `site_edits`.
- `scripts/catalogue/README.md` says both.

**The import files its disagreements as suggestions** (owner, 2026-12-06: in #54, which `plan.mjs`,
`summary.mjs`, the README and DESIGN.md §5/§10 promised). Today two lists come back on every run, because
the field's last value is held until #54 files it:

- *both changed*: the place changed since the last run, and the sources changed too (`plan.listed.bothChanged`);
- *OSM changed under a value research set* (`plan.listed.osmUnderResearch`).

From now on:

- **One suggestion per place per run** holds every such field of that place: in `site_edits` or
  `center_edits`, with `suggested_by` null, `origin = 'import'` and a note naming the source key
  (`node/123`), in English *(my call: the admin's queue shows the place's current value beside the proposed
  one, and the key says where the value came from)*. The proposed value is the sources' value the run would
  have written (`target[f]` for a both-changed field, OSM's new value for one under research).
- **Only fields a suggestion may propose are filed.** A position goes as `latitude`/`longitude`, as a
  diver's would. A field outside the allow-list (`status`, `region_id`, `research`, `notice`, `source`,
  `min_depth_m`) is listed and held as today *(my call: a source's word on those is the admin's to take in
  Studio, and the allow-list is the one rule of what a suggestion may say)*.
- **A filed field's last value advances** to what the source said this run, as for any other field. The next
  run then files nothing for it until the source changes it again. If the admin rejects the suggestion,
  the place's value stays, and the run lists it as a *kept correction* from then on, which is what that list
  means. If he applies it, the place, the sources and the last value agree.
- **Inside the run's one transaction.** A run refused whole files nothing, and the dry run prints what it
  would file. It files on any place it reads, whatever its status *(my call)*: merged and deleted places are
  already left out by the run, and a hidden one is still the admin's to correct.
- **The report** gains a count of suggestions filed, and the two list titles say *filed as a suggestion*
  instead of *#54 will file*. A field held because it is outside the allow-list keeps its line.
- **The reset already deletes** `site_edits` (and from now on `center_edits`) on imported places, which takes
  these with it.
- **Tests:** `plan.test.mjs` (what is filed, what stays held, that the last value advances), `db.test.mjs`
  (the insert, in the run's transaction) and `reset.test.mjs` (`center_edits` goes).

**Paste and build go together.** Builds ≤ 16 offer only `active` rows, so after the paste a diver on such a
build loses sight of their own new place once it syncs back as `pending`. The section says to paste just
before the new build reaches TestFlight.

## The phone

### Local data

- `CATALOGUE_STATUS_VALUES` gains `pending` and `private`.
- Both local catalogue tables gain `rejected_at` and `rejection_note`, pulled and never pushed
  (server-authored, like `source`). On the server both are new columns of both place tables, written only
  by the admin functions; the push's column list leaves them out, and an erase clears the note.
  `approved_at` and `approved_by_review` are not needed on the phone *(my call)*: public means the status is
  neither `pending` nor `private`.
- `pickable` becomes "live and `status` in active, pending, private". The server sends `pending`/`private`
  only to their creator, and a guest's own places are on their phone only.
- **A guest's create writes `private`**; a signed-in diver's writes what the chips say.
- **The share choice is written to the local `status`.** That is the one server-authored column the
  catalogue repository now writes, and only through a dedicated `setPlaceSharing(id, 'pending' |
  'private')` path (the page's button, below) or the create/edit writes. `SERVER_AUTHORED` keeps stripping it from every other write.
- The settings table holds the last `my_standing` answer.
- **A new local table holds suggestions waiting to be sent** (owner, 2026-12-06, strip 5b). Called
  `queued_suggestions` here; the builder names it. Its columns: `id` (UUIDv7, made at *Send*), `kind`
  (`site` | `centre`), `place_id`, `fields` (JSON text, only the changed fields), `note`, and `created_at`.
  It is local only: never pulled, and not one of §7's synced tables. A row is deleted once the server has it.

### New dive site / New dive centre (strips 1, 2, 2b)

- **The chips.** *Who sees it* (*Kdo ji uvidí* for a site, *Kdo ho uvidí* for a centre), with *Everyone* /
  *Only me* at the foot above Save. *Everyone* is chosen by default.
- **The line under the chips**, by viewer and choice:

  | Viewer and choice | Line |
  |---|---|
  | diver, *Everyone* | `cap_everyone` |
  | trusted, *Everyone* | `cap_trusted` |
  | *Only me* | `cap_only` |
  | *Everyone* with no position | `cap_needpos`, in ink, which outranks the others |

- **The head note** becomes *the name is required, and the position to share it*.
- **A guest's form has no chips** (strip 3b). Its head keeps today's `required` (*the name is the only thing
  required*), and today's guest line (`guestNote`) becomes the board's `guest_head`: only yours, on this
  phone, shared from its page once signed in. Save needs the name alone. The *Create* row's guest meta
  (*kept on this phone until you sign in*) stays as it is.
- **Save.** It is quiet (the existing `newPlaceSaveUnavailable`) while the name is empty, *or* while
  *Everyone* is chosen and there is no position. *Only me* saves with the name alone.
- **The write.** `status` is `pending` for *Everyone* and `private` for *Only me*. A trusted diver's place
  goes up as `pending` too, and the server answers `active`.

### The place's page (strip 3, pick A)

`DiveSiteScreen` and `DiveCenterScreen`:

- **Own places.** For the viewer's own place (`createdBy` is the viewer, or a guest's phone-only row) with
  status `pending`/`private`: a surface card under the name with the title and sentence for the state
  (table above, with a centre variant of each sentence), and *Edit* in the top row.
- ***Only yours* shares from the card** (strip 3c). The sentence says what sharing gives (`st_only_t`, text
  A), and under it an outlined *Share with the community* button, monochrome like every control.
  - **Signed in:** pressing it opens an action sheet: the line the form shows for this diver (`cap_everyone`,
    or `cap_trusted` for a trusted diver), *Share with the community* and *Cancel* (pick B). Sharing writes
    `pending` through `setPlaceSharing`, and the card becomes *In review* (or, for a trusted diver, the place
    turns public after the sync answers).
  - **Without a position** the button is quiet (0.35, as Save) and `share_needpos` sits under it, in ink.
  - **A guest** gets the sign-in sheet instead: `guest_share`, *Sign in or create an account*, *Cancel*.
- ***Not added to the community*** (strip 3d) says we looked at the place and chose not to add it
  (`st_no_t`), and has **no button**. When the place has a `rejection_note`, a block under the sentence shows
  it, labelled `reason_note` (*Our note*), as the admin wrote it.
- **Public places.** *Suggest a correction* in the top row.
- **Guests.** For a guest on a public place, *Suggest a correction* opens the sign-in sheet (strip 6, pick
  B): the note line *Suggestions come from signed-in divers.*, the app's *Sign in or create an account*
  action, and *Cancel*. The share button's sheet is the same sheet with its own line. One sheet component
  serves both, and the share confirmation too.
- **After a suggestion is sent**, the page shows the one-time sent line at its top until the diver leaves.
- **Merged places** stay "not found", as today.

### Edit (strip 4)

- **Routes.** `/site/[id]/edit` and `/center/[id]/edit`: the New place page in an edit mode.
  - The title is *Edit dive site* / *Edit centre*, and the top row has *Cancel*.
  - Every field is filled in, and *Save changes* replaces *Save*.
  - The near-match offer is not shown *(my call)*: the place exists, and duplicates are now the admin's to merge.
- **The chips hold the current sharing.** In review, they show *Everyone* with the line `cap_review`.
  Choosing *Only me* shows `cap_leave`, and saving takes the place out of review. For a place that is only
  yours, the chips show *Only me* with `cap_only`, and choosing *Everyone* sends it to review, with the
  position rule.
- **A place we did not add** shows *Only me* with `cap_only_short` (*Only you see it.*), which says nothing
  about sharing again (owner, 2026-12-07). Choosing *Everyone* still sends it to review, and its line is
  `cap_everyone` even for a trusted diver, because a rejected place always goes to review.
- **A guest's Edit has no chips**, as their form.
- **The write** marks the row dirty with the new status. It is an ordinary local write, and the push
  carries it.

### Suggest a correction (strip 5, pick A)

- **Routes.** `/site/[id]/suggest` and `/center/[id]/suggest`. The page is the place's form filled with
  its current values.
  - The title is *Suggest a correction*, with *Cancel* in the top row, the head line `suggest_head`, and
    the *Note* block first (*only Ponor reads it*).
  - A field the diver changed shows `was {value}` under it. Only changed fields are sent.
- **Send suggestion** is quiet until a field changed or the note has text (`nothing`). It never depends on
  signal, so the page has no offline state.
- **Pressing it writes one row** into the local queue (above), the way saving a dive writes a row. The page
  closes, and the place page shows `sent`. The write asks for a sync as any save does (`onLocalWrite`, so the
  10-second debounce of §7.5). Online, the suggestion reaches the queue within seconds; without signal it
  waits, and the screen looks the same either way. *My call:* `sent` keeps its words (*Suggestion sent*) for
  a suggestion still on the phone, as a signed-in diver's place saved without signal reads *In review*
  before its push. The pending-changes indicator counts it until it is out.
- **The sync sends the queue** after its push and before its pull, oldest first, one call each to
  `suggest_site_edit` or `suggest_center_edit` with the row's id. A row the server took is deleted.
  - **A failure that a retry can fix** (no signal, a paused server, a timeout, an expired session) leaves
    the row, stops the sending for this cycle, and fails the cycle as a failed push does today, so the
    engine's back-off retries it.
  - **A refusal a retry cannot fix** deletes the row, and the sending goes on *(my call: one bad row must not
    hold up every later suggestion, nor the diver's sync)*. These are the suggest functions' own refusals:
    the place no longer takes suggestions (hidden or deleted since), or a field it may not propose. They are
    told apart by the function's SQLSTATE (`23503` no public place, `22023` bad fields, `42703` a field it
    may not propose; anything else, `28000` included, is retryable). The diver is not told: they were
    thanked already, and the place they suggested on is gone from their view.
- **Who can queue.** A signed-in diver only: a guest gets the sign-in sheet (strip 6). The position can be
  moved but not cleared, on the page and on the server.
- **What still owes the server.** §7.4's gate (`countUnsyncedRows`, before *Sign out* wipes the phone) and
  the pending-changes indicator (`usePendingChanges`) both count queued suggestions, so signing out cannot
  lose one unseen. A wipe (sign-out after its warning, account deletion) empties the queue with the rest.
  *Start over* keeps it *(my call: a suggestion is not part of the logbook)*.

### Lists (strip 7)

- `placePicker`'s `Provenance` gains two states: *in review* (own, `pending`) and *only yours* (own,
  `private`, rejected or not). On a place the diver has dived, that word leads the meta line, as #93's marks do.
- The same words appear in the Sites and Centres directories and on the map's card, wherever those show a
  place's provenance or #93's marks *(the builder finds each place where provenance is shown)*.
- **A guest's own place reads *only yours*** (strip 3b): the status decides before the guest/signed-in split.
  `phoneOnly` (*on this phone only · not shared yet*) is left, unchanged, for a guest's place made on a build
  before this one, which still goes up shared.
- Map marks do not change.

### Account deletion (strip 8, pick B)

`settings.deleteAccountBody` becomes the board's `del_b` (en and cs). The kept-places sentence after
deletion still reads `dive_sites_kept` and `dive_centers_kept`, which now count places in review too.

### Words

The site strings are in the board's strip 9 and in `gen54.py`'s `W` table, kept in
`.superpowers/kept/issue-54/canvas/`. The builder copies them from there into `en.ts` and `cs.ts`, and
retypes none. *We* is Ponor. Keys of options not picked stay in `W` because the board still draws them,
and are **not** copied: `share_switch` and `cap_switch_on` (1B), `line_review` (3B), `pos_missing` (2bB),
`st_only_tB` (3c, text B), `reason_why` and `reason_code` (3dB), and `w_phone` (unused). New keys from
3b–3d: `required_guest` (today's `required`), `guest_head`, `share`, `share_needpos`, `guest_share`,
`cap_only_short`, `reason_note`; changed: `cap_only`, `st_only_t`, `st_no_t`. The board
draws one centre sentence (`st_review_tc`), so the remaining centre
versions are written here, for the builder to copy as they are.

| Key (centre) | English | Czech |
|---|---|---|
| `cap_everyone` | as the site's | Ostatní ho uvidí po kontrole. Do té doby ho vidíte jen vy a můžete na něm cokoli změnit. |
| `cap_trusted` | as the site's | Ostatní ho uvidí hned po synchronizaci. |
| `cap_only` | as the site's | Uvidíte ho jen vy. Sdílet ho můžete později z jeho stránky. |
| `cap_only_short` | as the site's | Uvidíte ho jen vy. |
| `share_needpos` | as the site's | Ostatní potřebují vědět, kde je. Nejdřív mu přes Upravit doplňte polohu. |
| `cap_review` | as the site's | V kontrole. Ostatní ho uvidí, až ho schválíme. |
| `cap_leave` | as the site's | Už nebude v kontrole. Uvidíte ho jen vy. |
| `st_only_t` | Nobody else sees this centre. Share it, and other divers can find it and name it on their dives. | Toto centrum nikdo jiný nevidí. Když ho nasdílíte, najdou ho i ostatní potápěči a budou ho moct uvádět u svých ponorů. |
| `st_no_t` | We looked at this centre and decided not to add it to the community. It stays yours: only you see it, and your dives keep it. | Toto centrum jsme posoudili a rozhodli se ho do komunity nepřidat. Zůstává vaše: vidíte ho jen vy a vaše ponory ho mají dál. |
| `suggest_head` | Only what you change is sent, with your note. The centre stays as it is until we accept it. | Odešle se jen to, co změníte, a vaše poznámka. Centrum zůstane, jak je, dokud opravu nepřijmeme. |
| `sent` | Suggestion sent. Thank you — the centre changes once we accept it. | Návrh odeslán. Děkujeme — centrum se změní, až ho přijmeme. |
| `edit_centre` | Edit centre | Upravit centrum |

The English site lines say *it*, which fits a centre too. `cap_needpos`, `guest_head`, `share`,
`guest_share`, `reason_note`, the card titles and the meta words read the same for both.

### Tokens

No new colour. The caption in ink (`cap_needpos`) and the status card use existing styles where one
exists (`captionText` in `fg`, the surface card #93 uses without its outline). Any new style goes into
`styles.ts` and DESIGN.md §0.6.

## The fake sync server and tests

- **`src/testing/fakeSyncServer.ts`** learns the visibility rule, the status function, late edits,
  `my_standing`, both suggest functions with the phone's id (a second send of one id files nothing), and
  account deletion B. App tests run against it.
- **The queue's tests** (Jest): a suggestion written without signal goes with the next sync and leaves the
  queue; a lost answer files it once; a retryable failure keeps it and fails the cycle; a refusal drops it
  and the next one still goes; the sign-out gate and the indicator count it.
- **The parity tests** (`syncRpcParity`, `catalogueRpcParity` and `schemaParity`):
  - learn the new columns and the `status` grant;
  - hold the trigger to being the only writer of status for client roles;
  - hold the two suggest allow-lists to their tables;
  - hold the admin functions to being granted to nobody.
- **RLS tests** run on a throwaway `postgis/postgis` container (the #31 harness, kept in
  `.superpowers/kept/issue-31/pgcheck/`, paths rewritten). They need the owner's OK to pull the image. The
  test SQL is committed under `supabase/tests/` *(my call)*, with a README line on running it. The tests
  prove:
  - another diver can neither see nor update a place in review or a private one, and a guest cannot see one;
  - the creator cannot update a public place;
  - a late edit and an edit to someone else's place each file a suggestion and the push still succeeds;
  - a place without a position stays private, whatever the push says;
  - a trusted diver's place is public at once, and the third approval makes a diver trusted;
  - search and `similar_sites` show a pending place to its creator only;
  - `delete_account` keeps places in review and deletes the other private ones;
  - each admin function stamps `updated_at`;
  - `reject_place`'s note reaches only the creator, and `approve_place` clears it;
  - a place pushed as `private` from a guest's first sign-in stays private;
  - a suggestion sent twice with one id is filed once, and one on a merged place lands on the survivor;
  - both the fresh install and the upgrade path work.
- **On the iPhone simulator**, dark and light, en and cs: create a place shared and kept, the position
  rule, the page card in each state (a guest's place too), sharing from the card (the sheet for a diver and
  for a trusted one, the quiet button without a position, a guest's sign-in sheet), a rejected place with
  and without a note, edit, take back, share again through Edit, a guest's form without chips, suggest (the
  *was …* line, nothing to send, sent, and a suggestion made in airplane mode that goes once signal is
  back), a guest's sheet, and the list words. The admin's side runs against the local stack
  or the project, with the owner's OK.

## DESIGN.md

- **§2.3:** the new-place flow, with the chips and the position rule; a guest's form without them, and
  today's guest lines (*joins the community map when you sign in*) rewritten.
- **§5:** the community model rewritten as review → public → suggestions, with trusted divers, rejection and
  re-sharing, and the admin in Studio until #56. Its import paragraph says the disagreements are now filed
  as suggestions, not promised to #54.
- **§6:** the new columns (`rejection_note` among them), `contributors`, `review_settings`, `center_edits`
  and `review_queue`.
- **§7:** the push reads `status` as a wish, late edits become suggestions, and the cycle sends the
  queued suggestions between its push and its pull.
- **§8:** account deletion under pick B.
- **§10:**
  - the board's picks;
  - no in-app admin edit, and therefore no admin marker yet;
  - the guest's word bending #93's rule;
  - the position rule;
  - the late-edit mechanism;
  - `approved_by_review`;
  - old builds ≤ 16 and paste-with-build;
  - suggestions queued on the phone (the owner's 5b call, which replaces the issue's "signed-in and online
    only");
  - a guest's places always *Only me* (3b), which reverses #19's "they reach the community at sign-in";
  - sharing from the page through a sheet (3c), and a rejected place with no share button but the admin's
    note (3d);
  - the import filing its disagreements, which keeps the promise §5 and §10 made to #54.
- **§9:** the shelf entry for sharing a place in review with a buddy stays as it is; #126 (sharing several
  own places at once) joins the shelf.

## Order of work, and collisions

- **PR #125 (#114, push in parts) is open and touches the same files:** file 4, file 2, `sync.ts`,
  `syncRpcParity`, `catalogueCaps` and the README. Build #54's server half on top of it once it merges, and
  rebase before opening the PR.
- **The SQL lands as edits to the existing files**, as #93 did: 2, 3, 4, 5, 6 and 9 (`site_details`), plus
  the caps file if a new text column needs a cap (`contributors.note`, `edits.origin`). `scripts/catalogue/`
  changes too (above): `plan.mjs`, `db.mjs`, `summary.mjs`, `reset.mjs` and the README. The *Applying #54* section in
  `supabase/README.md` carries the upgrade path:
  1. columns and grants;
  2. the trigger;
  3. the new policies;
  4. the functions;
  5. the existing-places statements, with the owner's list query.

## Left to the builder

- How `my_standing` is called: its own RPC in `syncNow` (preferred), or a key on `pull_changes`'
  envelope if older builds provably ignore unknown envelope keys.
- The exact shape of `review_queue` and of the nearby-places column.
- Whether `kind` functions or per-table functions read better in the parity tests.
- Where the sent line's one-time state lives (a route param or a module-level flag cleared on leave).
- The queue table's name, and whether its sending sits in `syncNow` or a step beside it, as long as it runs
  after the push and before the pull.
- The exact `review_settings` shape, as long as the admin can change *N* in Studio without a migration.

## After the merge

- The owner pastes *Applying #54* (with his edits to the existing-places list), and a TestFlight build
  follows straight away.
- Board `b54` moves from *Work in progress* to page **B** (*Creation and pickers*), where New dive site
  lives, and the Reference card goes back to "none right now".
- #22 is ticked.

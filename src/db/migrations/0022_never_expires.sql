-- #144: a card can say it does not expire, apart from a date nobody entered (before, both were a null
-- `expires_on`). False on every row an installed build left behind, so those read *Not set*: Ponor
-- cannot tell which they were, and guesses neither (the owner's pick 2 A). Never true beside a date.
--
-- **The last two statements are §10's rule for a pulled column (#91's entry), narrowed.** ponor.app goes
-- out with #144 at the merge and the phone build later, so a card marked on the web can be pulled by a
-- build without the column, which drops `never_expires` and moves its watermark past it. A delta pull
-- would never send it again, and `applyPulledRows` takes a row only when it is newer than the copy here.
-- A flag can be true only after *Applying #144*, pasted on or after 2026-12-15, so the account's
-- watermark goes back to that instant (never forward) with its position, and every clean card stamped
-- since is stamped at the epoch, so the server's copy wins. Not 0016's whole reset: since #115
-- `sync_state` also holds whose logbook this is, and a missing watermark reads as *never downloaded*.
-- A card this phone still owes keeps its stamp: the push sends it, and its answer is the server's row.
-- **One window is accepted, not mended** (as 0017's was): the push comes before the pull, and this build
-- sends `never_expires` whole. So a card the old build edited offline after pulling it without the flag,
-- still unsent when this build is installed, pushes `false` over the web's `true`; and so does a card
-- saved here in the seconds before the first pull lands. The card then reads *Not set* everywhere, and
-- the diver marks it again. Closing it would take a device-only *unknown* mark the push leaves out.
ALTER TABLE `certifications` ADD `never_expires` integer DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE `sync_state` SET `last_pulled_at` = '2026-12-15T00:00:00.000Z', `position` = NULL WHERE `id` = 'sync_state' AND `last_pulled_at` > '2026-12-15T00:00:00.000Z';--> statement-breakpoint
UPDATE `certifications` SET `updated_at` = '1970-01-01T00:00:00.000Z' WHERE `dirty` = 0 AND `updated_at` >= '2026-12-15T00:00:00.000Z';

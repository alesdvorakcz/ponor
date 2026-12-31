-- #196: a centre lists the sites it goes to (`DiveCenter.siteIds`), rendered by the server from its own table
-- (file 17) and empty on every centre an installed build left behind.
--
-- **The last two statements are §10's rule for a pulled column (#91's entry), narrowed as 0022's were.**
-- ponor.app goes out with #196 at the merge and the phone build later, and a build without the column keeps
-- syncing: it pulls a centre the import gave a list, drops `site_ids` and moves its watermark past it. A delta
-- pull would never send that centre again, and `applyPulledRows` takes a row only when it is newer than the
-- copy here. A list can be filled only after *Applying #196*, pasted on or after 2026-12-31, so the watermark
-- goes back to that day, never forward, and every clean centre stamped since is stamped at the epoch, so the
-- server's copy wins. **The position goes whatever the watermark is**: a download the old build left half way
-- keeps the watermark of the last one that finished, or none, and going on from its position would pass over
-- the centres stored before it for good. (SQLite's `min` of a null is null, so *never pulled* stays so.) **Both watermarks, the account's and a guest's**: a guest downloads
-- the catalogue too. Not 0016's whole reset: `sync_state` also holds whose logbook this is (#115), and a
-- missing watermark reads as *never downloaded*. A centre this phone still owes keeps its stamp: the push
-- sends it, and the push's answer carries the server's whole row, its list included.
ALTER TABLE `dive_centers` ADD `site_ids` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
UPDATE `sync_state` SET `last_pulled_at` = min(`last_pulled_at`, '2026-12-31T00:00:00.000Z'), `position` = NULL WHERE `id` IN ('sync_state', 'guest_catalogue');--> statement-breakpoint
UPDATE `dive_centers` SET `updated_at` = '1970-01-01T00:00:00.000Z' WHERE `dirty` = 0 AND `updated_at` >= '2026-12-31T00:00:00.000Z';

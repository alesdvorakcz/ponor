-- #93: where a place came from (DESIGN.md §6). `source` is server-authored and nullable on both
-- catalogue tables, so a device that already holds places takes it with no data step.
--
-- **The last three statements make the next pull a full one**, as 0014's did for #91 (DESIGN.md §10:
-- the next pulled column needs the same statements). After the owner pastes *Applying #93*, a build
-- from before it keeps syncing: it pulls the places the backfill stamped, drops `source` (it has no
-- column for it) and moves its watermark past them. A delta pull from that watermark would never send
-- them again, and `applyPulledRows` takes a row only when it is newer than the copy here, which they
-- are not. So both watermarks go, the account's and a guest's, with any position beside them
-- (db/syncState.ts reads no row as *never pulled* and *no position*), and every clean site and centre
-- is stamped at the epoch, so the server's copy wins. A place this phone still owes keeps its stamp:
-- the push sends it, and the push's answer carries the server's whole row.
ALTER TABLE `dive_centers` ADD `source` text;--> statement-breakpoint
ALTER TABLE `dive_sites` ADD `source` text;--> statement-breakpoint
DELETE FROM `sync_state` WHERE 1 = 1;--> statement-breakpoint
UPDATE `dive_sites` SET `updated_at` = '1970-01-01T00:00:00.000Z' WHERE `dirty` = 0;--> statement-breakpoint
UPDATE `dive_centers` SET `updated_at` = '1970-01-01T00:00:00.000Z' WHERE `dirty` = 0;

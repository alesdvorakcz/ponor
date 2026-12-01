-- #91: the site research data structure (DESIGN.md §6). The server half is edited in the same
-- change (supabase/migrations, files 2, 3, 4, 8 and the new file 9).
--
-- `dive_regions` is the curated region list every phone pulls and none pushes, so it has no dirty
-- flag. `site_details_cache` is device-only: the last researched detail this phone fetched for a
-- site, kept as the RPC's JSON document. A site's four new columns are nullable, so a device that
-- already holds sites takes them with no data step.
--
-- **The last two statements make the next pull a full one.** A build from before #91 keeps syncing
-- after the server paste: it pulls the sites research has written, drops the four columns it has no
-- room for, ignores `dive_regions`, and moves its watermark past all of it. A delta pull from that
-- watermark would never send those rows again, and `applyPulledRows` takes a row only when it is
-- newer than the copy here, which they are not. So the watermark goes (db/syncState.ts reads no row
-- as *never pulled*), and every clean site is stamped at the epoch, so the server's copy wins. A site
-- this phone still owes keeps its stamp: the push sends it, and the push's answer carries the
-- server's whole row. The cost is one full pull, which §7 already calls free, and an export made
-- offline before it, which shows those sites as last changed in 1970 (DESIGN.md §10).
CREATE TABLE `dive_regions` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text,
	`countries` text DEFAULT '[]' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` text
);
--> statement-breakpoint
CREATE TABLE `site_details_cache` (
	`site_id` text PRIMARY KEY NOT NULL,
	`document` text NOT NULL,
	`fetched_at` text NOT NULL
);
--> statement-breakpoint
ALTER TABLE `dive_sites` ADD `region_id` text;--> statement-breakpoint
ALTER TABLE `dive_sites` ADD `min_depth_m` real;--> statement-breakpoint
ALTER TABLE `dive_sites` ADD `research` text;--> statement-breakpoint
ALTER TABLE `dive_sites` ADD `notice` text;--> statement-breakpoint
DELETE FROM `sync_state` WHERE 1 = 1;--> statement-breakpoint
UPDATE `dive_sites` SET `updated_at` = '1970-01-01T00:00:00.000Z' WHERE `dirty` = 0;

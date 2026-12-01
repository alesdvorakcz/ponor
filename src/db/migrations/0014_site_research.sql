-- #91: the site research data structure (DESIGN.md §6). The server half is edited in the same
-- change (supabase/migrations, files 2, 3, 4, 8 and the new file 9).
--
-- `dive_regions` is the curated region list every phone pulls and none pushes, so it has no dirty
-- flag. `site_details_cache` is device-only: the last researched detail this phone fetched for a
-- site, kept as the RPC's JSON document. A site's four new columns are nullable, so a device that
-- already holds sites takes them with no data step; the next pull fills what the server has.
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
ALTER TABLE `dive_sites` ADD `notice` text;
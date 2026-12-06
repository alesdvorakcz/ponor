-- #54: a place an admin turned down keeps when and why (DESIGN.md §6). `rejected_at` and `rejection_note`
-- are server-authored and nullable on both catalogue tables, so a device that already holds places takes
-- them with no data step. The server's `approved_at` and `approved_via` have no column here: nothing on a
-- phone reads them.
--
-- **No watermark reset, unlike 0014 and 0016.** Those had to re-pull rows the backfill had already stamped.
-- A rejection is written with a new `updated_at` (the review functions stamp it), so the delta pull after
-- the watermark brings every row whose `rejected_at` matters; the rows a phone holds now have none.
ALTER TABLE `dive_centers` ADD `rejected_at` text;--> statement-breakpoint
ALTER TABLE `dive_centers` ADD `rejection_note` text;--> statement-breakpoint
ALTER TABLE `dive_sites` ADD `rejected_at` text;--> statement-breakpoint
ALTER TABLE `dive_sites` ADD `rejection_note` text;
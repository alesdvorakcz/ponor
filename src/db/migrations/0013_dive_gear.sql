-- A dive holds the ids of the diver's own gear items (#58), and M1h's accessory word set goes.
-- The owner's call: the old words are dropped, not converted — a converted torch would be one
-- generic item per type, and renaming it later would rewrite dives that had a different torch.
-- The server half is edited in the same change (supabase/migrations, files 2 and 4).
--
-- `gear` is NOT NULL with a `'[]'` default, so a device that already holds dives can take it
-- (0001's header records why SQLite needs the default on a table with rows).
ALTER TABLE `dives` ADD `gear` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `dives` DROP COLUMN `equipment`;
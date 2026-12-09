-- The diver's own versions of public places (#55), a new private synced table in `gear_items`'
-- shape. The server half is created in the same change (supabase/migrations, file 11).
--
-- A new table, so `dirty integer not null` needs no default here, for 0002's reason: the table
-- is empty by construction, and every writer is `src/db/placeVersions.ts` through Drizzle, whose
-- insert type will not compile without the flag. No sync watermark reset: a pull before the
-- server half is pasted simply returns no versions, and the next pull after it brings them all.
CREATE TABLE `place_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`fields` text DEFAULT '{}' NOT NULL,
	`waiting` text DEFAULT '{}' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` text,
	`dirty` integer NOT NULL
);

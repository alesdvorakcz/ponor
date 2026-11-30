-- The diver's own gear (#58), a new private synced table in `certifications`' shape. The
-- server half is created in the same change (supabase/migrations, files 2-4).
--
-- A new table, so `dirty integer not null` needs no default here, for 0002's reason: the table
-- is empty by construction, and every writer is `src/db/gearItems.ts` through Drizzle, whose
-- insert type will not compile without the flag.
CREATE TABLE `gear_items` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text,
	`type` text,
	`retired_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` text,
	`dirty` integer NOT NULL
);

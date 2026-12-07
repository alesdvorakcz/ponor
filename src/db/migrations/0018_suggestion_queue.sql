-- #54: corrections the diver sent wait on the phone until the sync files them (DESIGN.md §7). A new
-- device-only table, so nothing existing changes and a device that already holds places needs no data
-- step. It is not a synced table: no `updated_at`, no `dirty`, no `deleted_at`; a row is deleted once the
-- server has it.
CREATE TABLE `queued_suggestions` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`place_id` text NOT NULL,
	`fields` text NOT NULL,
	`note` text,
	`created_at` text NOT NULL
);

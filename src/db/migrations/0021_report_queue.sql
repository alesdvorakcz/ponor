-- #57: reports of a public place wait on the phone until the sync files them (DESIGN.md §7), as 0018's
-- suggestions do. A new device-only table: nothing existing changes and no data step is needed. Not a
-- synced table: no `updated_at`, no `dirty`, no `deleted_at`; a row is deleted once the server has it.
CREATE TABLE `queued_reports` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`place_id` text NOT NULL,
	`reason` text NOT NULL,
	`note` text,
	`created_at` text NOT NULL
);

-- Whose logbook this phone keeps (#115): the account's id and address, on a row of its own. Null on
-- every row an installed build left behind; a phone that is signed in learns them at its next sync.
ALTER TABLE `sync_state` ADD `user_id` text;--> statement-breakpoint
ALTER TABLE `sync_state` ADD `email` text;
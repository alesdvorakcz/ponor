-- #267: a dive site carries its own pictures (`DiveSite.pictures`), rendered by the server from its own table
-- (file 18) and empty on every site an installed build left behind.
--
-- **The last two statements are §10's rule for a pulled column (#91's entry), as 0023 wrote them for a centre's
-- sites**, which says why each part is there. ponor.app goes out with #267 at the merge and the phone build later;
-- a build without the column pulls a site the loader gave a picture, drops `pictures` and moves its watermark past
-- it. A picture can be written only after *Applying #267*, pasted on or after 2027-01-02, so both watermarks, the
-- account's and a guest's, go back to that day, never forward, any position goes, and every clean site stamped
-- since is stamped at the epoch, so the server's copy wins. A site this phone still owes keeps its stamp.
ALTER TABLE `dive_sites` ADD `pictures` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
UPDATE `sync_state` SET `last_pulled_at` = min(`last_pulled_at`, '2027-01-02T00:00:00.000Z'), `position` = NULL WHERE `id` IN ('sync_state', 'guest_catalogue');--> statement-breakpoint
UPDATE `dive_sites` SET `updated_at` = '1970-01-01T00:00:00.000Z' WHERE `dirty` = 0 AND `updated_at` >= '2027-01-02T00:00:00.000Z';

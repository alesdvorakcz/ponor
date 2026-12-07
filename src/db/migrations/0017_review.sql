-- #54: a place an admin turned down keeps when and why (DESIGN.md §6). `rejected_at` and `rejection_note`
-- are server-authored and nullable on both catalogue tables, so a device that already holds places takes
-- them with no data step. The server's `approved_at` and `approved_via` have no column here: `sync_site`
-- keeps them on the server, and nothing on a phone would read them.
--
-- **No watermark reset, unlike 0014 and 0016.** Those had to re-pull rows a server backfill had already
-- stamped; here the server writes `rejected_at` only by rejecting, and stamps `updated_at` when it does,
-- so a rejection made after this migration comes with the next pull. **One window is accepted, not
-- mended:** a rejection pulled by this phone on a build ≤ 16 after the server paste arrived as `private`
-- with `rejected_at` dropped, and the watermark moved past it. After the update that place has
-- `rejected_at` null, so it reads *Only yours* with *Share* instead of *Not added*, without the note. The
-- server still holds the rejection, and a share from a phone that has not seen it is no share: the place
-- stays `private`, and the push's answer brings the rejection and the note down (*Not added*); only a
-- share after that goes to review (trust never overrules one). Any change to the row does the same. Only the owner's TestFlight phones run such a build, the
-- window is from the paste to the update, and a reset would make every phone download the catalogue again.
ALTER TABLE `dive_centers` ADD `rejected_at` text;--> statement-breakpoint
ALTER TABLE `dive_centers` ADD `rejection_note` text;--> statement-breakpoint
ALTER TABLE `dive_sites` ADD `rejected_at` text;--> statement-breakpoint
ALTER TABLE `dive_sites` ADD `rejection_note` text;
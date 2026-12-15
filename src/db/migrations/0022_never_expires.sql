-- #144: a card can say it does not expire, apart from a date nobody entered (before, both were a null
-- `expires_on`). False on every row an installed build left behind, so those read *Not set*: Ponor
-- cannot tell which they were, and guesses neither (the owner's pick 2 A). Never true beside a date.
ALTER TABLE `certifications` ADD `never_expires` integer DEFAULT false NOT NULL;
-- Where an unfinished download got to (#76): a pull comes in pages, and this is what the next page
-- starts from. Null for a download that finished or never began, which is every row here today, so
-- the watermark an installed build left behind stays as it is.
ALTER TABLE `sync_state` ADD `position` text;

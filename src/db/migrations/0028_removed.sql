-- Withdrawn and removed become two things (beta feedback #82, settled 2026-11-23). Withdrawn keeps
-- its page with a banner; removed is a legal or ethical takedown: a tombstone, out of every list,
-- its files readable by admins until an admin purges removed content. `state` gains the value
-- 'removed' on preprints and their versions; these columns say when, why, and whether the
-- content has been purged.
ALTER TABLE `preprints` ADD `removed_at` text;
--> statement-breakpoint
ALTER TABLE `preprints` ADD `removal_reason` text;
--> statement-breakpoint
ALTER TABLE `preprints` ADD `purged_at` text;

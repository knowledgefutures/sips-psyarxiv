-- DOI trouble staff can see: the last error's code and when it happened, kept while a version
-- waits to be sent again, and the earlier versions' DOIs its last record named (`isVersionOf`),
-- so a version that registers later can be added to it.
ALTER TABLE `version_dois` ADD `error_code` text;--> statement-breakpoint
ALTER TABLE `version_dois` ADD `error_at` text;--> statement-breakpoint
ALTER TABLE `version_dois` ADD `version_of` text;--> statement-breakpoint
UPDATE `version_dois` SET `error_at` = `updated_at` WHERE `error` IS NOT NULL;

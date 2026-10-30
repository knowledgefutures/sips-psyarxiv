CREATE TABLE `catalog_aggregates` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`computed_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `preprint_versions_file_idx` ON `preprint_versions` (`file_hash`);--> statement-breakpoint
CREATE INDEX `preprints_state_posted_idx` ON `preprints` (`state`,`version_posted_at`,`seq`);--> statement-breakpoint
CREATE INDEX `submissions_file_idx` ON `submissions` (`file_hash`);
CREATE TABLE `osf_records` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
ALTER TABLE `people` ADD `orcid_verified` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `people` ADD `affiliation` text;--> statement-breakpoint
ALTER TABLE `people` ADD `profile` text;--> statement-breakpoint
ALTER TABLE `preprint_versions` ADD `osf_id` text;--> statement-breakpoint
ALTER TABLE `preprint_versions` ADD `osf_file_id` text;--> statement-breakpoint
ALTER TABLE `preprint_versions` ADD `osf_download_url` text;--> statement-breakpoint
ALTER TABLE `preprint_versions` ADD `file_revisions` integer;--> statement-breakpoint
ALTER TABLE `preprint_versions` ADD `withdrawal_reason` text;--> statement-breakpoint
ALTER TABLE `preprints` ADD `osf_submitter_id` text;--> statement-breakpoint
ALTER TABLE `preprints` ADD `osf_node_id` text;--> statement-breakpoint
ALTER TABLE `preprints` ADD `osf_node_status` text;--> statement-breakpoint
CREATE INDEX `preprints_osf_submitter_idx` ON `preprints` (`osf_submitter_id`);--> statement-breakpoint
ALTER TABLE `submissions` ADD `source` text DEFAULT 'native' NOT NULL;--> statement-breakpoint
ALTER TABLE `submissions` ADD `osf_id` text;--> statement-breakpoint
CREATE INDEX `submissions_source_idx` ON `submissions` (`source`,`state`);--> statement-breakpoint
ALTER TABLE `withdrawal_requests` ADD `source` text DEFAULT 'native' NOT NULL;--> statement-breakpoint
CREATE INDEX `withdrawal_requests_preprint_idx` ON `withdrawal_requests` (`preprint_id`);
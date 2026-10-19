CREATE TABLE `osf_files` (
	`id` text PRIMARY KEY NOT NULL,
	`preprint_id` text NOT NULL,
	`osf_version_id` text NOT NULL,
	`revision` integer NOT NULL,
	`latest` integer DEFAULT false NOT NULL,
	`url` text NOT NULL,
	`posted_at` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`r2_key` text,
	`file_name` text,
	`content_type` text,
	`size` integer,
	`error` text,
	`copied_at` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `osf_files_queue_idx` ON `osf_files` (`status`,`latest`,`posted_at`);
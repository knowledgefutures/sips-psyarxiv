CREATE TABLE `beta_updates` (
	`id` text PRIMARY KEY NOT NULL,
	`date` text NOT NULL,
	`kind` text DEFAULT 'fix' NOT NULL,
	`title` text NOT NULL,
	`body` text,
	`feedback_ids` text DEFAULT '[]' NOT NULL,
	`created_by` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `beta_updates_date_idx` ON `beta_updates` (`date`);
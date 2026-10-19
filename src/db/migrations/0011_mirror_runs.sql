CREATE TABLE `mirror_runs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`started_at` text NOT NULL,
	`finished_at` text NOT NULL,
	`copied` integer DEFAULT 0 NOT NULL,
	`bytes` integer DEFAULT 0 NOT NULL,
	`retried` integer DEFAULT 0 NOT NULL,
	`gone` integer DEFAULT 0 NOT NULL,
	`throttled` integer DEFAULT false NOT NULL,
	`last_file_id` text,
	`note` text
);
--> statement-breakpoint
CREATE INDEX `mirror_runs_started_idx` ON `mirror_runs` (`started_at`);
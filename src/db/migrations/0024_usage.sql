CREATE TABLE `osf_metrics` (
	`osf_id` text PRIMARY KEY NOT NULL,
	`preprint_id` text NOT NULL,
	`version` integer NOT NULL,
	`views` integer NOT NULL,
	`downloads` integer NOT NULL,
	`captured_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `osf_metrics_preprint_idx` ON `osf_metrics` (`preprint_id`,`version`);--> statement-breakpoint
CREATE TABLE `usage_daily` (
	`preprint_id` text NOT NULL,
	`version` integer NOT NULL,
	`kind` text NOT NULL,
	`day` text NOT NULL,
	`total` integer NOT NULL,
	`uniq` integer NOT NULL,
	PRIMARY KEY(`preprint_id`, `version`, `kind`, `day`)
);
--> statement-breakpoint
CREATE INDEX `usage_daily_day_idx` ON `usage_daily` (`day`);--> statement-breakpoint
CREATE TABLE `usage_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`at` text NOT NULL,
	`day` text NOT NULL,
	`preprint_id` text NOT NULL,
	`version` integer NOT NULL,
	`kind` text NOT NULL,
	`visitor` text NOT NULL,
	`host` text,
	`country` text,
	`referrer` text,
	`bot` integer DEFAULT false NOT NULL,
	`staff` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE INDEX `usage_events_day_idx` ON `usage_events` (`day`);
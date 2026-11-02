CREATE TABLE `feedback_label_links` (
	`feedback_id` text NOT NULL,
	`label_id` text NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	PRIMARY KEY(`feedback_id`, `label_id`)
);
--> statement-breakpoint
CREATE INDEX `feedback_label_links_label_idx` ON `feedback_label_links` (`label_id`);--> statement-breakpoint
CREATE TABLE `feedback_labels` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`color` text DEFAULT 'gray' NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `feedback_labels_name_idx` ON `feedback_labels` (`name`);--> statement-breakpoint
INSERT INTO `feedback_labels` (`id`, `name`, `color`, `position`) VALUES
	(lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-a' || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6))), 'Tabled', 'amber', 0),
	(lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-a' || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6))), 'Aspirational', 'violet', 1);

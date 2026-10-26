CREATE TABLE `feedback_comments` (
	`id` text PRIMARY KEY NOT NULL,
	`feedback_id` text NOT NULL,
	`user_id` text NOT NULL,
	`author_image` text,
	`body` text NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `feedback_comments_feedback_idx` ON `feedback_comments` (`feedback_id`,`created_at`);
-- Given and family names for authors; existing rows keep only `name`, split at deposit time.
ALTER TABLE `submission_authors` ADD `given_name` text;--> statement-breakpoint
ALTER TABLE `submission_authors` ADD `family_name` text;--> statement-breakpoint
ALTER TABLE `people` ADD `given_name` text;--> statement-breakpoint
ALTER TABLE `people` ADD `family_name` text;

CREATE TABLE `member_institutions` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`url` text,
	`position` integer DEFAULT 0 NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `moderation_checks` (
	`key` text PRIMARY KEY NOT NULL,
	`label` text NOT NULL,
	`message` text DEFAULT '' NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
-- The checks that were fixed in code (src/shared/workflow.ts), with a draft line for the authors.
INSERT INTO `moderation_checks` (`key`, `label`, `message`, `position`) VALUES
	('title', 'Title matches the manuscript', 'The title in the form does not match the title in the manuscript. Please make them the same.', 0),
	('authors', 'Author list and order match the manuscript', 'The author list in the form does not match the manuscript. Please list the same authors in the same order.', 1),
	('contact', 'Manuscript has a contact email', 'The manuscript needs a contact email on its title page.', 2),
	('scope', 'In scope for psychological science', 'The manuscript does not appear to be within the scope of PsyArXiv, which covers the psychological sciences.', 3),
	('file', 'File is the complete manuscript', 'The uploaded file does not appear to be the complete manuscript. Please upload the full manuscript.', 4),
	('language', 'The stated language matches the manuscript', 'The language selected in the form does not match the manuscript. Please correct it.', 5);

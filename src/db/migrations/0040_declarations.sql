-- Declarations a submitter confirms before submitting (beta feedback #195; SIPS, 2026-12-02).
-- The wording is kept once per version, never per submission: admins edit it under Staff,
-- Declarations, which saves a new version, and the newest is the one asked. A submission records
-- which version was confirmed, when, and by whom; submitting needs every statement confirmed.
CREATE TABLE `declaration_sets` (
	`id` text PRIMARY KEY NOT NULL,
	`version` integer NOT NULL,
	`statements` text NOT NULL,
	`created_by` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX `declaration_sets_version_idx` ON `declaration_sets` (`version`);--> statement-breakpoint
INSERT INTO `declaration_sets` (`id`, `version`, `statements`) VALUES ('declarations-v1', 1, json_array(
	'I confirm I have the approval of all coauthors to submit the manuscript to PsyArXiv, where it will be displayed publicly in perpetuity upon acceptance.',
	'I confirm that the author list and author order is complete and accurate.',
	'I selected an appropriate license for the submitted work to which all coauthors agree.',
	'Where relevant, I have obtained appropriate ethics approval/exemption for the posted research; the ethics-granting institution holds ethical oversight to this work.',
	'I have the right to distribute the submitted work. Inclusion of this work on PsyArXiv does not violate the rights of any person or entity, including privacy rights.'
));--> statement-breakpoint
ALTER TABLE `submissions` ADD `declaration_set_id` text;--> statement-breakpoint
ALTER TABLE `submissions` ADD `declared_at` text;--> statement-breakpoint
ALTER TABLE `submissions` ADD `declared_by` text;

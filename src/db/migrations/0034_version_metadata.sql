-- Each version keeps its own metadata (planning/sips/psyarxiv/version-model.md): the version
-- row takes the license, statements, keywords and language, `version_authors` the authors as
-- printed, `version_subjects` the subjects. Accept copies them from the submission; the OSF
-- import writes them from the scrape. Versions accepted here are filled from their submissions
-- below; imported ones wait for the import to be run again.
ALTER TABLE `preprint_versions` ADD `license_id` text;--> statement-breakpoint
ALTER TABLE `preprint_versions` ADD `has_coi` integer;--> statement-breakpoint
ALTER TABLE `preprint_versions` ADD `coi_statement` text;--> statement-breakpoint
ALTER TABLE `preprint_versions` ADD `data_status` text;--> statement-breakpoint
ALTER TABLE `preprint_versions` ADD `data_links` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `preprint_versions` ADD `prereg_status` text;--> statement-breakpoint
ALTER TABLE `preprint_versions` ADD `prereg_links` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `preprint_versions` ADD `materials_status` text;--> statement-breakpoint
ALTER TABLE `preprint_versions` ADD `materials_links` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `preprint_versions` ADD `tags` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `preprint_versions` ADD `language` text DEFAULT 'en' NOT NULL;--> statement-breakpoint
CREATE TABLE `version_authors` (
	`version_id` text NOT NULL,
	`position` integer NOT NULL,
	`person_id` text NOT NULL,
	`name` text NOT NULL,
	`given_name` text,
	`family_name` text,
	`orcid` text,
	`affiliation` text,
	`affiliation_ror` text,
	PRIMARY KEY(`version_id`, `position`)
);--> statement-breakpoint
CREATE INDEX `version_authors_person_idx` ON `version_authors` (`person_id`);--> statement-breakpoint
CREATE TABLE `version_subjects` (
	`version_id` text NOT NULL,
	`subject_id` text NOT NULL,
	PRIMARY KEY(`version_id`, `subject_id`)
);--> statement-breakpoint
UPDATE `preprint_versions` SET
	`license_id` = s.license_id, `has_coi` = s.has_coi, `coi_statement` = s.coi_statement,
	`data_status` = s.data_status, `data_links` = s.data_links,
	`prereg_status` = s.prereg_status, `prereg_links` = s.prereg_links,
	`materials_status` = s.materials_status, `materials_links` = s.materials_links,
	`tags` = s.tags, `language` = s.language
FROM `submissions` s
WHERE s.id = `preprint_versions`.submission_id AND s.source = 'native' AND s.state = 'accepted';--> statement-breakpoint
INSERT OR IGNORE INTO `version_authors` (`version_id`, `position`, `person_id`, `name`,
	`given_name`, `family_name`, `orcid`, `affiliation`, `affiliation_ror`)
SELECT v.id, a.position, a.person_id, a.name, a.given_name, a.family_name, a.orcid,
	a.affiliation, CASE WHEN a.affiliation IS NOT NULL THEN a.affiliation_ror END
FROM `preprint_versions` v
JOIN `submissions` s ON s.id = v.submission_id AND s.source = 'native' AND s.state = 'accepted'
JOIN `submission_authors` a ON a.submission_id = s.id
WHERE a.person_id IS NOT NULL;--> statement-breakpoint
INSERT OR IGNORE INTO `version_subjects` (`version_id`, `subject_id`)
SELECT v.id, ss.subject_id
FROM `preprint_versions` v
JOIN `submissions` s ON s.id = v.submission_id AND s.source = 'native' AND s.state = 'accepted'
JOIN `submission_subjects` ss ON ss.submission_id = s.id;

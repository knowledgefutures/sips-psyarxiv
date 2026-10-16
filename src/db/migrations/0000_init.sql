CREATE TABLE `email_log` (
	`id` text PRIMARY KEY NOT NULL,
	`to_address` text NOT NULL,
	`from_address` text NOT NULL,
	`subject` text NOT NULL,
	`body` text NOT NULL,
	`template_name` text,
	`entity_type` text,
	`entity_id` text,
	`status` text NOT NULL,
	`error` text,
	`sent_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `email_log_sent_idx` ON `email_log` (`sent_at`);--> statement-breakpoint
CREATE TABLE `events` (
	`id` text PRIMARY KEY NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text NOT NULL,
	`actor_id` text,
	`kind` text NOT NULL,
	`from_state` text,
	`to_state` text,
	`public_message` text,
	`private_note` text,
	`data` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `events_entity_idx` ON `events` (`entity_type`,`entity_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `files` (
	`hash` text PRIMARY KEY NOT NULL,
	`size` integer NOT NULL,
	`mime_type` text NOT NULL,
	`uploaded_by` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `licenses` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`short_name` text,
	`url` text,
	`selectable` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE `message_templates` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`public_reason` text,
	`body` text NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`usage_count` integer DEFAULT 0 NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `orcid_cache` (
	`orcid` text PRIMARY KEY NOT NULL,
	`name` text,
	`works_count` integer,
	`works` text,
	`error` text,
	`fetched_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `people` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`orcid` text,
	`user_id` text,
	`osf_created_at` text
);
--> statement-breakpoint
CREATE INDEX `people_orcid_idx` ON `people` (`orcid`);--> statement-breakpoint
CREATE INDEX `people_user_idx` ON `people` (`user_id`);--> statement-breakpoint
CREATE TABLE `preprint_authors` (
	`preprint_id` text NOT NULL,
	`person_id` text NOT NULL,
	`position` integer NOT NULL,
	PRIMARY KEY(`preprint_id`, `position`)
);
--> statement-breakpoint
CREATE INDEX `preprint_authors_person_idx` ON `preprint_authors` (`person_id`);--> statement-breakpoint
CREATE TABLE `preprint_subjects` (
	`preprint_id` text NOT NULL,
	`subject_id` text NOT NULL,
	PRIMARY KEY(`preprint_id`, `subject_id`)
);
--> statement-breakpoint
CREATE INDEX `preprint_subjects_subject_idx` ON `preprint_subjects` (`subject_id`);--> statement-breakpoint
CREATE TABLE `preprint_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`preprint_id` text NOT NULL,
	`version` integer NOT NULL,
	`title` text NOT NULL,
	`abstract` text,
	`doi` text,
	`posted_at` text,
	`state` text DEFAULT 'published' NOT NULL,
	`withdrawn_at` text,
	`file_hash` text,
	`file_name` text,
	`submission_id` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `preprint_versions_preprint_idx` ON `preprint_versions` (`preprint_id`,`version`);--> statement-breakpoint
CREATE TABLE `preprints` (
	`id` text PRIMARY KEY NOT NULL,
	`seq` integer NOT NULL,
	`title` text NOT NULL,
	`abstract` text,
	`state` text DEFAULT 'published' NOT NULL,
	`current_version` integer DEFAULT 1 NOT NULL,
	`first_posted_at` text,
	`version_posted_at` text,
	`modified_at` text,
	`withdrawn_at` text,
	`withdrawal_reason` text,
	`license_id` text,
	`publication_doi` text,
	`has_coi` integer,
	`coi_statement` text,
	`data_status` text,
	`data_links` text DEFAULT '[]' NOT NULL,
	`prereg_status` text,
	`prereg_links` text DEFAULT '[]' NOT NULL,
	`materials_status` text,
	`materials_links` text DEFAULT '[]' NOT NULL,
	`tags` text DEFAULT '[]' NOT NULL,
	`language` text DEFAULT 'en' NOT NULL,
	`author_count` integer DEFAULT 0 NOT NULL,
	`first_author` text,
	`source` text DEFAULT 'native' NOT NULL,
	`osf_url` text,
	`osf_download_url` text,
	`submitter_id` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `preprints_seq_unique` ON `preprints` (`seq`);--> statement-breakpoint
CREATE INDEX `preprints_first_posted_idx` ON `preprints` (`first_posted_at`);--> statement-breakpoint
CREATE INDEX `preprints_state_idx` ON `preprints` (`state`);--> statement-breakpoint
CREATE INDEX `preprints_license_idx` ON `preprints` (`license_id`);--> statement-breakpoint
CREATE INDEX `preprints_submitter_idx` ON `preprints` (`submitter_id`);--> statement-breakpoint
CREATE TABLE `subjects` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`parent_id` text,
	`depth` integer DEFAULT 0 NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`active` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE INDEX `subjects_parent_idx` ON `subjects` (`parent_id`);--> statement-breakpoint
CREATE TABLE `submission_authors` (
	`id` text PRIMARY KEY NOT NULL,
	`submission_id` text NOT NULL,
	`position` integer NOT NULL,
	`name` text NOT NULL,
	`email` text,
	`orcid` text,
	`affiliation` text,
	`user_id` text,
	`person_id` text
);
--> statement-breakpoint
CREATE INDEX `submission_authors_submission_idx` ON `submission_authors` (`submission_id`,`position`);--> statement-breakpoint
CREATE TABLE `submission_flags` (
	`id` text PRIMARY KEY NOT NULL,
	`submission_id` text NOT NULL,
	`kind` text NOT NULL,
	`value` text,
	`note` text,
	`created_by` text NOT NULL,
	`resolved_at` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `submission_flags_submission_idx` ON `submission_flags` (`submission_id`);--> statement-breakpoint
CREATE TABLE `submission_subjects` (
	`submission_id` text NOT NULL,
	`subject_id` text NOT NULL,
	PRIMARY KEY(`submission_id`, `subject_id`)
);
--> statement-breakpoint
CREATE TABLE `submissions` (
	`id` text PRIMARY KEY NOT NULL,
	`preprint_id` text,
	`version` integer,
	`submitter_id` text NOT NULL,
	`state` text DEFAULT 'draft' NOT NULL,
	`title` text DEFAULT '' NOT NULL,
	`abstract` text DEFAULT '' NOT NULL,
	`license_id` text,
	`has_coi` integer,
	`coi_statement` text,
	`data_status` text,
	`data_links` text DEFAULT '[]' NOT NULL,
	`prereg_status` text,
	`prereg_links` text DEFAULT '[]' NOT NULL,
	`materials_status` text,
	`materials_links` text DEFAULT '[]' NOT NULL,
	`tags` text DEFAULT '[]' NOT NULL,
	`language` text DEFAULT 'en' NOT NULL,
	`publication_doi` text,
	`file_hash` text,
	`file_name` text,
	`file_size` integer,
	`file_mime` text,
	`change_note` text,
	`submitted_at` text,
	`decided_at` text,
	`decided_by` text,
	`claimed_by` text,
	`claimed_at` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `submissions_state_idx` ON `submissions` (`state`,`submitted_at`);--> statement-breakpoint
CREATE INDEX `submissions_submitter_idx` ON `submissions` (`submitter_id`);--> statement-breakpoint
CREATE INDEX `submissions_preprint_idx` ON `submissions` (`preprint_id`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`name` text NOT NULL,
	`role` text DEFAULT 'author' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`orcid` text,
	`affiliation` text,
	`languages` text DEFAULT '[]' NOT NULL,
	`last_seen_at` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);--> statement-breakpoint
CREATE TABLE `withdrawal_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`preprint_id` text NOT NULL,
	`requester_id` text NOT NULL,
	`reason` text NOT NULL,
	`state` text DEFAULT 'pending' NOT NULL,
	`decided_by` text,
	`decided_at` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `withdrawal_requests_state_idx` ON `withdrawal_requests` (`state`);
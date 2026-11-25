-- Who could edit each imported preprint on OSF (beta feedback #128, #146): its contributors with
-- an OSF account and their permission (admin, write, read). Loaded from the scrape by
-- tools/osf/permissions.mjs; rights read it (src/worker/submissions/access.ts).
CREATE TABLE `preprint_permissions` (
	`preprint_id` text NOT NULL,
	`person_id` text NOT NULL,
	`permission` text NOT NULL,
	PRIMARY KEY(`preprint_id`, `person_id`)
);--> statement-breakpoint
CREATE INDEX `preprint_permissions_person_idx` ON `preprint_permissions` (`person_id`);

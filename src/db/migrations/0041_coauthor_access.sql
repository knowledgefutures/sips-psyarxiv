-- What each co-author may do with a submission and the preprint it becomes (SIPS, 2026-12-02):
-- `edit`, what the submitter may, or `view`, listed under My preprints with no actions. A
-- co-author gets it once they sign in with a verified email that matches their row
-- (submissions/coauthors.ts). The submitter's own row is ignored: they always have full access.
ALTER TABLE `submission_authors` ADD `access` text DEFAULT 'view' NOT NULL;--> statement-breakpoint
CREATE INDEX `submission_authors_user_idx` ON `submission_authors` (`user_id`);--> statement-breakpoint
CREATE INDEX `submission_authors_email_idx` ON `submission_authors` (`email`);

-- A base DOI per preprint (dois/scheme.ts): a `version_dois` row of kind `base`, keyed
-- `base:<preprint id>` at version 0, sent and settled like a version's; once registered live
-- its DOI goes into `preprints.base_doi`, as a version's goes into `preprint_versions.doi`.
ALTER TABLE `version_dois` ADD `kind` text DEFAULT 'version' NOT NULL;--> statement-breakpoint
ALTER TABLE `preprints` ADD `base_doi` text;

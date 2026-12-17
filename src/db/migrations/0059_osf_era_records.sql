-- The OSF-era DOIs into the site's own DOI flow (planning: sips/psyarxiv/doi-single-flow.md):
-- what Crossref holds for their authors that the tables had no place for, and a hold for DOIs
-- that must not be sent yet. The rows themselves are loaded by tools/single-flow/import.ts.
ALTER TABLE `version_authors` ADD `suffix` text;--> statement-breakpoint
ALTER TABLE `version_authors` ADD `orcid_authenticated` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `version_authors` ADD `more_affiliations` text;--> statement-breakpoint
ALTER TABLE `version_dois` ADD `hold` text;

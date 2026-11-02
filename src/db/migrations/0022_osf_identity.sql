ALTER TABLE `users` ADD `orcid_verified` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `osf_guid` text;--> statement-breakpoint
CREATE UNIQUE INDEX `users_osf_guid_unique` ON `users` (`osf_guid`);
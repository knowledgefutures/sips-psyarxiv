CREATE TABLE `version_dois` (
	`version_id` text PRIMARY KEY NOT NULL,
	`preprint_id` text NOT NULL,
	`version` integer NOT NULL,
	`doi` text,
	`deposit_id` text,
	`mint_key` text,
	`mint_request` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`stale` integer DEFAULT true NOT NULL,
	`changed_at` text,
	`claimed_at` text,
	`deposit_at` text,
	`error` text,
	`sent_at` text,
	`registered_at` text,
	`mode` text,
	`deposit_status` text,
	`checked_at` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `version_dois_preprint_idx` ON `version_dois` (`preprint_id`);--> statement-breakpoint
CREATE INDEX `version_dois_stale_idx` ON `version_dois` (`stale`);--> statement-breakpoint
CREATE INDEX `version_dois_status_idx` ON `version_dois` (`status`);--> statement-breakpoint
CREATE INDEX `version_dois_deposit_status_idx` ON `version_dois` (`deposit_status`);--> statement-breakpoint
CREATE UNIQUE INDEX `version_dois_deposit_idx` ON `version_dois` (`deposit_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `version_dois_doi_idx` ON `version_dois` (`doi`);
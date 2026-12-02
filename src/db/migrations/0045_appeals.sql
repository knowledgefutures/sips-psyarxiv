-- An author's appeal of a rejection (beta feedback #197): one per decision, asked from their page
-- within 30 days. `appeal_state` is requested, denied or granted; cleared by the next decision.
ALTER TABLE `submissions` ADD `appeal_state` text;--> statement-breakpoint
ALTER TABLE `submissions` ADD `appeal_at` text;--> statement-breakpoint
CREATE INDEX `submissions_appeal_idx` ON `submissions` (`appeal_state`) WHERE `appeal_state` IS NOT NULL;

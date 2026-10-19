-- Lookups by person and by actor that the OSF history made hot. Without the first, counting a
-- submitter's prior rejections by authorship scanned every author row per result: the
-- moderation history page took 16 s and read 16 million rows to show 50.
CREATE INDEX IF NOT EXISTS `submission_authors_person_idx` ON `submission_authors` (`person_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `events_actor_idx` ON `events` (`actor_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `withdrawal_requests_requester_idx` ON `withdrawal_requests` (`requester_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `submissions_source_submitter_idx` ON `submissions` (`source`, `submitter_id`, `state`);

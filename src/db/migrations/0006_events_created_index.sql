-- "All decisions" spans several outcomes, which the (to_state, created_at) index can't return in
-- date order. Walking the log newest-first by date and filtering stops after one page instead of
-- sorting every decision (98,000 rows read for the first page without it).
CREATE INDEX IF NOT EXISTS `events_created_idx` ON `events` (`created_at`);

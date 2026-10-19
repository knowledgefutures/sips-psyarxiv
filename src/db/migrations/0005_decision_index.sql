-- The decision history lists every accept, reject, revision request and withdrawal — OSF's and
-- this site's — newest first, filtered by outcome. Index the outcome and the date together so
-- that is a range read, not a sort of the whole event log.
CREATE INDEX IF NOT EXISTS `events_decision_idx` ON `events` (`to_state`, `created_at`);

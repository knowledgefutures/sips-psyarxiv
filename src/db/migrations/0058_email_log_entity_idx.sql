-- Mail about one submission: each submit reads who was already told and how many co-authors
-- were sent a receipt (notify.ts `receiptAddresses`), which scanned the whole log twice.
CREATE INDEX IF NOT EXISTS `email_log_entity_idx` ON `email_log` (`entity_type`, `entity_id`);

-- A decision changed later (Travis, 2026-12-02): the replaced decision's event keeps its place in
-- the log and points at the `decision_changed` event that replaced it, so counts and charts take
-- only the standing decision while the record keeps both. Few rows ever carry one.
ALTER TABLE `events` ADD `superseded_by` text;--> statement-breakpoint
CREATE INDEX `events_superseded_idx` ON `events` (`superseded_by`) WHERE `superseded_by` IS NOT NULL;

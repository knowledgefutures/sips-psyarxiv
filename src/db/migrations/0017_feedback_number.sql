ALTER TABLE `feedback` ADD `number` integer;--> statement-breakpoint
-- Notes already left are numbered in the order they arrived.
UPDATE `feedback` SET `number` = (
  SELECT count(*) FROM `feedback` f2
  WHERE f2.created_at < feedback.created_at
    OR (f2.created_at = feedback.created_at AND f2.id <= feedback.id)
);--> statement-breakpoint
CREATE UNIQUE INDEX `feedback_number_idx` ON `feedback` (`number`);

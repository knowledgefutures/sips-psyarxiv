-- Staging files its feedback in production's list (src/worker/feedback.ts). On production,
-- `site` is the origin a relayed note was left on, null for notes left here.
ALTER TABLE `feedback` ADD `site` text;
--> statement-breakpoint
-- On staging, a note waiting for production to collect it: under the SHA-256 of a one-time
-- token, for two minutes at most, its screenshot in the file store.
CREATE TABLE `feedback_outbox` (
  `token_hash` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL,
  `email` text NOT NULL,
  `body` text NOT NULL,
  `has_screenshot` integer DEFAULT 0 NOT NULL,
  `created_at` text DEFAULT (datetime('now')) NOT NULL
);

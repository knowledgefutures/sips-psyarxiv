-- The KF Auth `sub` that took over a row by its email (middleware.ts `findOrCreateUser`), so the
-- next request finds the row by `sub`, and a different identity sharing the email can't.
ALTER TABLE `users` ADD `kf_sub` text;
--> statement-breakpoint
CREATE UNIQUE INDEX `users_kf_sub_idx` ON `users` (`kf_sub`);

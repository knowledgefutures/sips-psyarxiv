-- Given and family names on accounts, from KF Auth's given_name and family_name at each sign-in
-- (beta feedback #178). Null until the person signs in again, or when KF Auth has none.
ALTER TABLE `users` ADD `given_name` text;--> statement-breakpoint
ALTER TABLE `users` ADD `family_name` text;

-- The day's pseudonym for the IP alone, without the user agent: views and downloads from one
-- address are capped per version and day however many user agents it sends (usage.ts).
ALTER TABLE `usage_events` ADD `source` text;

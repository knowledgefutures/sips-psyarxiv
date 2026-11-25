-- Typed links to supplementary material on submissions and versions (beta feedback #159).
ALTER TABLE `submissions` ADD `supplement_links` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `preprint_versions` ADD `supplement_links` text DEFAULT '[]' NOT NULL;

-- The corresponding author, whose email is the only one required. Rows
-- saved before keep 0; with none marked, the first author is the corresponding author.
ALTER TABLE `submission_authors` ADD `corresponding` integer DEFAULT 0 NOT NULL;

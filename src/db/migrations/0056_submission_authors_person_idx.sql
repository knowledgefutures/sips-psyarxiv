-- Author entries by catalog person: adopting a co-author's people at sign-in checks who else is
-- listed on a row and moves the entries of a row merged away (submissions/coauthors.ts).
CREATE INDEX IF NOT EXISTS `submission_authors_person_idx` ON `submission_authors` (`person_id`);

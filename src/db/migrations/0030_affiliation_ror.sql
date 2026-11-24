-- An author's affiliation can carry its ROR id (beta feedback #39): picked from ROR suggestions
-- on the Authors step, or matched when a list is pasted. Free-text affiliations stay allowed;
-- the ROR id goes to Crossref with the deposit.
ALTER TABLE `submission_authors` ADD `affiliation_ror` text;

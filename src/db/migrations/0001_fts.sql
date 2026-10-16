-- Full-text search over the catalog (crum Q11, Q12).
--
-- FTS5 gives the query language systematic reviewers asked for: AND / OR / NOT, "exact
-- phrases", prefix truncation (memor*), NEAR(), and column filters (title: abstract: author:
-- tag: subject:). src/worker/catalog/query.ts translates the site's search syntax into it.
--
-- No stemming (unicode61, not porter): a reviewer's "memory" must not silently match
-- "memorize". Truncation is explicit, as in PsycINFO and PubMed.
--
-- Keyed by preprints.seq. Rows are written by src/worker/catalog/fts.ts and the importer.
CREATE VIRTUAL TABLE `preprints_fts` USING fts5(
  title,
  abstract,
  author,
  tag,
  subject,
  tokenize = 'unicode61 remove_diacritics 2'
);

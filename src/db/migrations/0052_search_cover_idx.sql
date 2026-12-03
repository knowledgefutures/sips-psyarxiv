-- Everything a search reads from preprints besides the list's own columns: the state test, the
-- sort keys and the facet columns. A search joins each full-text match to its preprint, and the
-- rows are large (abstracts), so a common word read most of the table for the count, the list
-- and the facets: `social` 108k pages, with this 6k (local copy, 2026-12-02).
CREATE INDEX IF NOT EXISTS `preprints_search_cover_idx` ON `preprints` (`seq`, `state`, `version_posted_at`, `first_posted_at`, `license_id`, `data_status`, `prereg_status`, `id`);

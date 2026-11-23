-- Staff → Preprints lists every preprint, posted and withdrawn, newest version first. The
-- existing (state, version_posted_at, seq) index serves one state at a time; across all of them
-- the page sorted every row (57k, measured 2026-11-23). This one reads just the page.
CREATE INDEX IF NOT EXISTS `preprints_posted_idx` ON `preprints` (`version_posted_at`, `seq`);

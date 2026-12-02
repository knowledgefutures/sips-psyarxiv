-- Removed becomes a kind of withdrawn (Kailey and Katie, 2026-12-01, after openRxiv's model):
-- one public status, Withdrawn, with a public statement; whether the files stay is part of the
-- withdrawal. `removed_at` now says when the files were removed (null while they are kept), and
-- `removal_category` why, for staff only: `person` (risk to a person), `public` (risk to the
-- public), `legal` (copyright or legal), `other`, or `osf` (withdrawn on OSF, which took the files
-- down; this site holds none of them). `removal_reason` is no longer used: the public statement
-- is `withdrawal_reason`.
ALTER TABLE `preprints` ADD `removal_category` text;
--> statement-breakpoint
-- Preprints removed here: withdrawn, files removed, the tombstone's reason as the statement.
UPDATE preprint_versions SET state = 'withdrawn',
  withdrawn_at = coalesce(withdrawn_at, (SELECT p.removed_at FROM preprints p WHERE p.id = preprint_versions.preprint_id))
WHERE state = 'removed';
--> statement-breakpoint
UPDATE preprints SET state = 'withdrawn', withdrawn_at = coalesce(withdrawn_at, removed_at),
  withdrawal_reason = coalesce(removal_reason, withdrawal_reason),
  removal_category = coalesce(removal_category, 'other')
WHERE state = 'removed';
--> statement-breakpoint
-- A purged preprint's cleared title, now that it reads as withdrawn.
UPDATE preprints SET title = 'Withdrawn preprint' WHERE purged_at IS NOT NULL AND title = 'Removed preprint';
--> statement-breakpoint
UPDATE preprint_versions SET title = 'Withdrawn preprint'
WHERE title = 'Removed preprint'
  AND preprint_id IN (SELECT id FROM preprints WHERE purged_at IS NOT NULL);
--> statement-breakpoint
-- Withdrawn on OSF: OSF took the files down with the withdrawal (#192), unless the withdrawal
-- was made here (an event of this site's own, no `source`).
UPDATE preprints SET removed_at = coalesce(withdrawn_at, modified_at, updated_at), removal_category = 'osf'
WHERE source = 'osf' AND state = 'withdrawn' AND removed_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM events e WHERE e.entity_type = 'preprint' AND e.entity_id = preprints.id
    AND e.kind = 'withdrawn' AND json_extract(e.data, '$.source') IS NULL);
--> statement-breakpoint
-- A removed preprint was out of search; a withdrawn one is found with the status filter.
INSERT INTO preprints_fts (rowid, title, abstract, author, tag, subject)
SELECT p.seq, p.title, p.abstract,
  coalesce((SELECT group_concat(name, '; ') FROM (
    SELECT pe.name FROM preprint_authors pa JOIN people pe ON pe.id = pa.person_id
    WHERE pa.preprint_id = p.id ORDER BY pa.position)), ''),
  coalesce((SELECT group_concat(value, '; ') FROM json_each(p.tags)), ''),
  coalesce((SELECT group_concat(s.name, '; ') FROM preprint_subjects ps
    JOIN subjects s ON s.id = ps.subject_id WHERE ps.preprint_id = p.id), '')
FROM preprints p
WHERE p.state = 'withdrawn' AND p.removed_at IS NOT NULL AND p.purged_at IS NULL
  AND p.removal_category != 'osf'
  AND NOT EXISTS (SELECT 1 FROM preprints_fts f WHERE f.rowid = p.seq);
--> statement-breakpoint
INSERT INTO catalog_aggregates (key, value, computed_at) VALUES ('changed', 'null', datetime('now'))
  ON CONFLICT(key) DO UPDATE SET value = excluded.value, computed_at = excluded.computed_at;

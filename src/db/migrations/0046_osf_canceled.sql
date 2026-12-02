-- OSF calls a submission its author pulled from the queue before a decision "withdrawn", and the
-- import kept those as withdrawn preprints with public tombstones (#194). They were never public:
-- no `date_published`, no DOI, and OSF shows them to nobody but moderators. Here they become what
-- the site calls them, canceled submissions (`source = 'osf'`, as OSF's rejected ones are), and
-- leave the catalog: their pages 404 and they count as no withdrawal.
--
-- The rule, checked against the OSF scrape of 2026-10 (Travis, 2026-12-02): an imported version
-- withdrawn with no DOI was never posted, with one exception, ty68s_v4 (posted 2026-07-14, no DOI
-- registered). In production that is 1,574 versions: 1,225 whole preprints and 349 later versions
-- of preprints that stay. tools/osf/model.mjs `isPublic` is the same rule for later imports.
CREATE TABLE `_canceled` AS
  SELECT v.id AS vid, v.preprint_id AS pid, v.version AS version,
    NOT EXISTS (SELECT 1 FROM preprint_versions o WHERE o.preprint_id = v.preprint_id
      AND NOT (o.state = 'withdrawn' AND o.doi IS NULL AND o.id != 'ty68s_v4')) AS standalone
  FROM preprint_versions v JOIN preprints p ON p.id = v.preprint_id
  WHERE p.source = 'osf' AND v.state = 'withdrawn' AND v.doi IS NULL AND v.id != 'ty68s_v4';
--> statement-breakpoint
INSERT OR IGNORE INTO submissions (id, preprint_id, version, submitter_id, state, title, abstract,
  license_id, has_coi, coi_statement, data_status, data_links, prereg_status, prereg_links,
  materials_status, materials_links, tags, language, submitted_at, decided_at, decided_by, source,
  osf_id, created_at, updated_at)
SELECT 'osf-' || v.id, CASE WHEN c.standalone THEN NULL ELSE v.preprint_id END, v.version,
  coalesce(p.osf_submitter_id, 'osf:unknown'), 'canceled', v.title,
  coalesce(v.abstract, CASE WHEN p.current_version = v.version THEN p.abstract END, ''),
  v.license_id, v.has_coi, v.coi_statement, v.data_status, v.data_links, v.prereg_status,
  v.prereg_links, v.materials_status, v.materials_links, v.tags, v.language, v.posted_at,
  v.withdrawn_at, NULL, 'osf', v.id, coalesce(v.posted_at, v.created_at), datetime('now')
FROM _canceled c JOIN preprint_versions v ON v.id = c.vid JOIN preprints p ON p.id = c.pid;
--> statement-breakpoint
INSERT OR IGNORE INTO submission_authors (id, submission_id, position, name, given_name,
  family_name, orcid, affiliation, affiliation_ror, person_id)
SELECT 'osf-' || a.version_id || '-' || a.position, 'osf-' || a.version_id, a.position, a.name,
  a.given_name, a.family_name, a.orcid, a.affiliation, a.affiliation_ror, a.person_id
FROM version_authors a WHERE a.version_id IN (SELECT vid FROM _canceled);
--> statement-breakpoint
INSERT OR IGNORE INTO submission_subjects (submission_id, subject_id)
SELECT 'osf-' || s.version_id, s.subject_id
FROM version_subjects s WHERE s.version_id IN (SELECT vid FROM _canceled);
--> statement-breakpoint
-- OSF's review actions on the version, and on a whole canceled preprint everything logged on it,
-- move to the submission.
UPDATE events SET entity_type = 'submission', entity_id = 'osf-' || json_extract(data, '$.osfVersion')
WHERE entity_type = 'preprint' AND json_extract(data, '$.osfVersion') IN (SELECT vid FROM _canceled);
--> statement-breakpoint
UPDATE events SET entity_type = 'submission',
  entity_id = (SELECT 'osf-' || c.vid FROM _canceled c WHERE c.pid = events.entity_id)
WHERE entity_type = 'preprint' AND entity_id IN (SELECT pid FROM _canceled WHERE standalone);
--> statement-breakpoint
-- OSF logged the author pulling it as a move to "withdrawn"; here that is a cancellation, which the
-- decision history does not count as a withdrawal.
UPDATE events SET to_state = 'canceled'
WHERE entity_type = 'submission' AND to_state = 'withdrawn'
  AND entity_id IN (SELECT 'osf-' || vid FROM _canceled);
--> statement-breakpoint
-- A whole canceled preprint's OSF "withdrawal request" was the author pulling it: kept as the
-- submission's cancellation, with their reason, and the request itself goes.
INSERT OR IGNORE INTO events (id, entity_type, entity_id, actor_id, kind, from_state, to_state,
  public_message, data, created_at)
SELECT 'osf-req-cancel-' || w.id, 'submission', 'osf-' || c.vid, w.requester_id, 'canceled',
  'pending', 'canceled', nullif(w.reason, '(no reason given)'),
  json_object('source', 'osf', 'withdrawalRequestId', w.id), coalesce(w.decided_at, w.created_at)
FROM withdrawal_requests w JOIN _canceled c ON c.pid = w.preprint_id AND c.standalone;
--> statement-breakpoint
DELETE FROM events WHERE entity_type = 'withdrawal' AND entity_id IN (
  SELECT w.id FROM withdrawal_requests w JOIN _canceled c ON c.pid = w.preprint_id AND c.standalone);
--> statement-breakpoint
DELETE FROM withdrawal_requests WHERE preprint_id IN (SELECT pid FROM _canceled WHERE standalone);
--> statement-breakpoint
DELETE FROM version_authors WHERE version_id IN (SELECT vid FROM _canceled);
--> statement-breakpoint
DELETE FROM version_subjects WHERE version_id IN (SELECT vid FROM _canceled);
--> statement-breakpoint
DELETE FROM version_dois WHERE version_id IN (SELECT vid FROM _canceled);
--> statement-breakpoint
DELETE FROM osf_files WHERE osf_version_id IN (SELECT vid FROM _canceled);
--> statement-breakpoint
DELETE FROM osf_metrics WHERE osf_id IN (SELECT vid FROM _canceled);
--> statement-breakpoint
DELETE FROM usage_daily WHERE EXISTS (SELECT 1 FROM _canceled c
  WHERE c.pid = usage_daily.preprint_id AND c.version = usage_daily.version);
--> statement-breakpoint
DELETE FROM usage_events WHERE EXISTS (SELECT 1 FROM _canceled c
  WHERE c.pid = usage_events.preprint_id AND c.version = usage_events.version);
--> statement-breakpoint
DELETE FROM preprint_versions WHERE id IN (SELECT vid FROM _canceled);
--> statement-breakpoint
-- A preprint that stays but whose latest version was a canceled one (sfuab, u8yjv) takes its
-- current version, dates and withdrawal from the latest version that is left.
UPDATE preprints SET
  current_version = (SELECT max(version) FROM preprint_versions v WHERE v.preprint_id = preprints.id),
  title = (SELECT v.title FROM preprint_versions v WHERE v.preprint_id = preprints.id ORDER BY v.version DESC LIMIT 1),
  abstract = coalesce((SELECT v.abstract FROM preprint_versions v WHERE v.preprint_id = preprints.id ORDER BY v.version DESC LIMIT 1), abstract),
  version_posted_at = (SELECT v.posted_at FROM preprint_versions v WHERE v.preprint_id = preprints.id ORDER BY v.version DESC LIMIT 1),
  withdrawn_at = CASE WHEN state = 'withdrawn' THEN (SELECT v.withdrawn_at FROM preprint_versions v WHERE v.preprint_id = preprints.id ORDER BY v.version DESC LIMIT 1) ELSE withdrawn_at END,
  withdrawal_reason = CASE WHEN state = 'withdrawn' THEN coalesce((SELECT v.withdrawal_reason FROM preprint_versions v WHERE v.preprint_id = preprints.id ORDER BY v.version DESC LIMIT 1), withdrawal_reason) ELSE withdrawal_reason END,
  updated_at = datetime('now')
WHERE id IN (SELECT pid FROM _canceled WHERE NOT standalone)
  AND current_version IN (SELECT version FROM _canceled c WHERE c.pid = preprints.id);
--> statement-breakpoint
DELETE FROM preprints_fts WHERE rowid IN (
  SELECT p.seq FROM preprints p JOIN _canceled c ON c.pid = p.id AND c.standalone);
--> statement-breakpoint
DELETE FROM preprint_authors WHERE preprint_id IN (SELECT pid FROM _canceled WHERE standalone);
--> statement-breakpoint
DELETE FROM preprint_subjects WHERE preprint_id IN (SELECT pid FROM _canceled WHERE standalone);
--> statement-breakpoint
DELETE FROM preprint_permissions WHERE preprint_id IN (SELECT pid FROM _canceled WHERE standalone);
--> statement-breakpoint
DELETE FROM version_dois WHERE preprint_id IN (SELECT pid FROM _canceled WHERE standalone);
--> statement-breakpoint
DELETE FROM osf_files WHERE preprint_id IN (SELECT pid FROM _canceled WHERE standalone);
--> statement-breakpoint
DELETE FROM osf_metrics WHERE preprint_id IN (SELECT pid FROM _canceled WHERE standalone);
--> statement-breakpoint
DELETE FROM preprints WHERE id IN (SELECT pid FROM _canceled WHERE standalone);
--> statement-breakpoint
-- The stored counts and facets are recomputed on the next cron run.
INSERT INTO catalog_aggregates (key, value, computed_at) VALUES ('changed', 'null', datetime('now'))
  ON CONFLICT(key) DO UPDATE SET value = excluded.value, computed_at = excluded.computed_at;
--> statement-breakpoint
DROP TABLE `_canceled`;

/**
 * Appeals from the author's side, and "Submit again" (beta feedback #196, #197; Travis,
 * 2026-12-02). The rules are shared/appeals.ts.
 *
 * Who may: the submitter, or for a submission from OSF's history, the account that claimed its
 * OSF submitter (osf-claim.ts). The staff side (answering) is in routes/moderation.ts.
 */
import type { AppealState } from '~/db/schema'
import { appealRule, type AppealRule } from '~/shared/appeals'

import type { WorkerEnv } from '../env'
import { HttpError, now } from '../http'

export interface AppealRow {
  id: string
  state: string
  source: 'native' | 'osf'
  title: string
  submitter_id: string
  decided_at: string | null
  appeal_state: AppealState | null
  appeal_at: string | null
}

/** Where an appeal stands, for the author and for staff. */
export interface AppealInfo {
  state: AppealState
  at: string | null
  reason: string | null
  /** The admin's answer when it was turned down or granted: the message, if any, and when. */
  answer: { message: string | null; at: string } | null
}

/** A submission of the user's own, OSF history included; a 404 otherwise. */
export async function loadMine(db: D1Database, id: string, userId: string): Promise<AppealRow> {
  const row = await db
    .prepare(
      `SELECT id, state, source, title, submitter_id, decided_at, appeal_state, appeal_at
       FROM submissions WHERE id = ?1 AND (submitter_id = ?2 OR submitter_id IN (
         SELECT id FROM people WHERE user_id = ?2 AND id LIKE 'osf:%') OR id IN (
         SELECT submission_id FROM submission_authors WHERE user_id = ?2 AND access = 'edit'))`,
    )
    .bind(id, userId)
    .first<AppealRow>()
  if (!row) throw new HttpError(404, 'No such submission')
  return row
}

export function ruleFor(row: AppealRow): AppealRule {
  return appealRule({
    state: row.state as never,
    appealState: row.appeal_state,
    decidedAt: row.decided_at,
  })
}

export async function appealFor(
  db: D1Database,
  submissionId: string,
  state: AppealState,
  at: string | null,
): Promise<AppealInfo> {
  const { results } = await db
    .prepare(
      `SELECT kind, public_message AS message, json_extract(data, '$.reason') AS reason,
         created_at AS at
       FROM events WHERE entity_type = 'submission' AND entity_id = ?
         AND kind IN ('appeal_requested', 'appeal_denied', 'appeal_granted', 'reopened')
         AND created_at >= coalesce(?, '')
       ORDER BY created_at`,
    )
    .bind(submissionId, at)
    .all<{ kind: string; message: string | null; reason: string | null; at: string }>()
  const asked = results.find((r) => r.kind === 'appeal_requested')
  const answer = results.find((r) => r.kind !== 'appeal_requested')
  return {
    state,
    at,
    reason: asked?.reason ?? null,
    answer: answer ? { message: answer.message, at: answer.at } : null,
  }
}

/** Record the author's appeal; false when someone else's change got there first. */
export async function requestAppeal(db: D1Database, row: AppealRow): Promise<boolean> {
  const rule = ruleFor(row)
  if (!rule.ok) throw new HttpError(409, rule.reason)
  const res = await db
    .prepare(
      `UPDATE submissions SET appeal_state = 'requested', appeal_at = ?, updated_at = ?
       WHERE id = ? AND state = 'rejected' AND appeal_state IS NULL
         AND coalesce(decided_at, '') = coalesce(?, '')`,
    )
    .bind(now(), now(), row.id, row.decided_at)
    .run()
  return !!res.meta.changes
}

/**
 * A new draft from a submission that was not accepted: its details, authors, subjects and file,
 * for the author to change and submit as a new submission. From OSF's history too, which has
 * no file here; the author's own author entry is tied to their account.
 */
export async function copyForResubmission(
  env: WorkerEnv,
  fromId: string,
  userId: string,
): Promise<string> {
  const id = crypto.randomUUID()
  const db = env.DB
  const { results: authors } = await db
    .prepare(
      `SELECT position, name, given_name, family_name, email, orcid, affiliation,
         affiliation_ror, corresponding, person_id,
         -- The first submitter keeps full access when a co-author with edit access submits again.
         CASE WHEN user_id = (SELECT submitter_id FROM submissions WHERE id = ?2) THEN 'edit'
              ELSE access END AS access,
         CASE WHEN user_id IS NOT NULL THEN user_id
              WHEN person_id IN (SELECT id FROM people WHERE user_id = ?1) THEN ?1 END AS user_id
       FROM submission_authors WHERE submission_id = ?2 ORDER BY position`,
    )
    .bind(userId, fromId)
    .all<Record<string, unknown>>()
  const authorStmt = (a: Record<string, unknown>) =>
    db
      .prepare(
        `INSERT INTO submission_authors (id, submission_id, position, name, given_name,
           family_name, email, orcid, affiliation, affiliation_ror, corresponding, user_id,
           person_id, access)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        crypto.randomUUID(),
        id,
        a['position'],
        a['name'],
        a['given_name'] ?? null,
        a['family_name'] ?? null,
        a['email'] ?? null,
        a['orcid'] ?? null,
        a['affiliation'] ?? null,
        a['affiliation_ror'] ?? null,
        a['corresponding'] ?? 0,
        a['user_id'] ?? null,
        a['person_id'] ?? null,
        a['access'] === 'edit' ? 'edit' : 'view',
      )
  // No authors came across (an OSF record without them): start from the submitter, as a new
  // submission does.
  if (!authors.length) {
    const u = await db
      .prepare(
        `SELECT name, given_name, family_name, email, orcid, affiliation, id AS user_id
         FROM users WHERE id = ?`,
      )
      .bind(userId)
      .first<Record<string, unknown>>()
    if (u) authors.push({ ...u, position: 0, corresponding: 1 })
  }
  await db.batch([
    db
      .prepare(
        `INSERT INTO submissions (id, submitter_id, state, title, abstract, license_id, has_coi,
           coi_statement, data_status, data_links, prereg_status, prereg_links, materials_status,
           materials_links, supplement_links, tags, language, publication_doi, file_hash,
           file_name, file_size, file_mime)
         SELECT ?, ?, 'draft', title, abstract, license_id, has_coi, coi_statement, data_status,
           data_links, prereg_status, prereg_links, materials_status, materials_links,
           supplement_links, tags, language, publication_doi, file_hash, file_name, file_size,
           file_mime
         FROM submissions WHERE id = ?`,
      )
      .bind(id, userId, fromId),
    ...authors.map(authorStmt),
    db
      .prepare(
        `INSERT INTO submission_subjects (submission_id, subject_id)
         SELECT ?, subject_id FROM submission_subjects WHERE submission_id = ?`,
      )
      .bind(id, fromId),
  ])
  return id
}

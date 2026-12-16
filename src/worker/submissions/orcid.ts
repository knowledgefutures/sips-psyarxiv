/**
 * The submitter's own author entry is copied from their account when the submission starts.
 * Submitting without an ORCID sends them to add one to their profile, which left that entry
 * without it, so moderators saw two ORCIDs for one person. An entry that
 * is theirs and has no ORCID takes the account's.
 */
import { joinName, type NameParts } from '~/shared/names'

export async function fillOwnOrcid(
  db: D1Database,
  userId: string,
  orcid: string,
  submissionId?: string,
  /** The ORCID record's names, for an entry of theirs whose names the author has not given. */
  names?: NameParts | null,
): Promise<void> {
  // Their entries on submissions still being written: their own, and since co-authors have
  // accounts (coauthors.ts), those others listed them on.
  const open = `submission_id IN (
           SELECT id FROM submissions
           WHERE state IN ('draft', 'revisions_requested')
             ${submissionId ? 'AND id = ?' : ''})`
  const scope = submissionId ? [submissionId] : []
  await db
    .prepare(
      `UPDATE submission_authors SET orcid = ?
       WHERE user_id = ? AND orcid IS NULL AND ${open}`,
    )
    .bind(orcid, userId, ...scope)
    .run()
  if (!names) return
  await db
    .prepare(
      `UPDATE submission_authors SET name = ?, given_name = ?, family_name = ?
       WHERE user_id = ? AND orcid = ? AND family_name IS NULL AND ${open}`,
    )
    .bind(
      joinName(names.givenName, names.familyName),
      names.givenName,
      names.familyName,
      userId,
      orcid,
      ...scope,
    )
    .run()
}

/** Each of these accounts' email address, which KF verified. */
export async function accountEmailsOf(
  db: D1Database,
  userIds: string[],
): Promise<Map<string, string>> {
  if (!userIds.length) return new Map()
  const { results } = await db
    .prepare(
      `SELECT id, lower(email) AS email FROM users WHERE id IN (SELECT value FROM json_each(?))`,
    )
    .bind(JSON.stringify([...new Set(userIds)]))
    .all<{ id: string; email: string }>()
  return new Map(results.map((r) => [r.id, r.email]))
}

/** The verified ORCID iD of each of these accounts that has one. */
export async function accountOrcids(
  db: D1Database,
  userIds: string[],
): Promise<Map<string, string>> {
  if (!userIds.length) return new Map()
  const { results } = await db
    .prepare(
      `SELECT id, orcid FROM users
       WHERE id IN (SELECT value FROM json_each(?)) AND orcid IS NOT NULL AND orcid_verified = 1`,
    )
    .bind(JSON.stringify([...new Set(userIds)]))
    .all<{ id: string; orcid: string }>()
  return new Map(results.map((r) => [r.id, r.orcid]))
}

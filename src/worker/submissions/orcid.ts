/**
 * The submitter's own author entry is copied from their account when the submission starts.
 * Submitting without an ORCID sends them to add one to their profile, which left that entry
 * without it, so moderators saw two ORCIDs for one person (beta feedback #24). An entry that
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
  const open = `submission_id IN (
           SELECT id FROM submissions
           WHERE submitter_id = ? AND state IN ('draft', 'revisions_requested')
             ${submissionId ? 'AND id = ?' : ''})`
  const scope = [userId, ...(submissionId ? [submissionId] : [])]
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

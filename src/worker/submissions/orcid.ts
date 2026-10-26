/**
 * The submitter's own author entry is copied from their account when the submission starts.
 * Submitting without an ORCID sends them to add one to their profile, which left that entry
 * without it, so moderators saw two ORCIDs for one person (beta feedback #24). An entry that
 * is theirs and has no ORCID takes the account's.
 */
export function fillOwnOrcid(
  db: D1Database,
  userId: string,
  orcid: string,
  submissionId?: string,
): Promise<D1Result> {
  return db
    .prepare(
      `UPDATE submission_authors SET orcid = ?
       WHERE user_id = ? AND orcid IS NULL
         AND submission_id IN (
           SELECT id FROM submissions
           WHERE submitter_id = ? AND state IN ('draft', 'revisions_requested')
             ${submissionId ? 'AND id = ?' : ''})`,
    )
    .bind(orcid, userId, userId, ...(submissionId ? [submissionId] : []))
    .run()
}

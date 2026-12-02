/**
 * Co-authors' accounts (SIPS, 2026-12-02). A submitter lists each author with an email; when a
 * person signs in with a KF account whose verified email is one of those, their rows become
 * theirs (`user_id`), and with it the access the submitter gave them (access.ts) and the ORCID
 * iD their account verified (#199). An unverified address never claims a row.
 *
 * Only the rows of submissions made here: OSF history has its own people and permissions.
 */
import type { PreprintPerson } from '~/shared/submission'

import { HttpError } from '../http'

export interface Claimant {
  id: string
  email: string
  orcid: string | null
  orcidVerified: boolean
}

/** Rows waiting for this account: a cheap read, so the write runs only when there are some. */
export async function claimAuthorRows(
  db: D1Database,
  user: Claimant,
  emailVerified: boolean | undefined,
): Promise<number> {
  if (!emailVerified) return 0
  const email = user.email.trim().toLowerCase()
  const waiting = await db
    .prepare(
      `SELECT 1 FROM submission_authors sa JOIN submissions s ON s.id = sa.submission_id
       WHERE sa.email = ? AND sa.user_id IS NULL AND s.source = 'native' LIMIT 1`,
    )
    .bind(email)
    .first()
  if (!waiting) return 0
  const orcid = user.orcidVerified ? user.orcid : null
  const [claimed] = await db.batch([
    db
      .prepare(
        `UPDATE submission_authors SET user_id = ?1
         WHERE email = ?2 AND user_id IS NULL
           AND submission_id IN (SELECT id FROM submissions WHERE source = 'native')`,
      )
      .bind(user.id, email),
    // Their verified iD onto rows still being written; a submitted one waits for its next edit.
    db
      .prepare(
        `UPDATE submission_authors SET orcid = ?2
         WHERE user_id = ?1 AND ?2 IS NOT NULL AND orcid IS NULL
           AND submission_id IN (
             SELECT id FROM submissions WHERE state IN ('draft', 'revisions_requested'))`,
      )
      .bind(user.id, orcid),
  ])
  return claimed?.meta.changes ?? 0
}

/** The authors of the preprint's latest accepted submission, with their access. */
export async function preprintPeople(
  db: D1Database,
  preprintId: string,
): Promise<{ submissionId: string; people: PreprintPerson[] } | null> {
  const sub = await db
    .prepare(
      `SELECT id, submitter_id AS submitterId FROM submissions
       WHERE preprint_id = ? AND state = 'accepted' AND source = 'native'
       ORDER BY version DESC LIMIT 1`,
    )
    .bind(preprintId)
    .first<{ id: string; submitterId: string }>()
  if (!sub) return null
  const { results } = await db
    .prepare(
      `SELECT id, name, email, access, user_id AS userId FROM submission_authors
       WHERE submission_id = ? ORDER BY position`,
    )
    .bind(sub.id)
    .all<{
      id: string
      name: string
      email: string | null
      access: string
      userId: string | null
    }>()
  return {
    submissionId: sub.id,
    people: results.map((r) => ({
      id: r.id,
      name: r.name,
      email: r.email,
      access: r.access === 'edit' ? 'edit' : 'view',
      submitter: r.userId === sub.submitterId,
      signedIn: !!r.userId,
    })),
  }
}

/**
 * Change co-authors' access on a posted preprint: on its latest accepted submission, and on an
 * open new version's rows for the same people (by email), so the change outlives that version.
 * The submitter's row isn't changed: they always have full access.
 */
export async function setPreprintAccess(
  db: D1Database,
  preprintId: string,
  changes: { id: string; access: 'edit' | 'view' }[],
): Promise<PreprintPerson[]> {
  const current = await preprintPeople(db, preprintId)
  if (!current) throw new HttpError(404, 'This preprint has no co-authors to give access to.')
  const byId = new Map(current.people.map((p) => [p.id, p]))
  const stmts: D1PreparedStatement[] = []
  for (const c of changes) {
    const person = byId.get(c.id)
    if (!person) throw new HttpError(422, 'That author is not on the latest version.')
    if (person.submitter || person.access === c.access) continue
    stmts.push(
      db.prepare('UPDATE submission_authors SET access = ? WHERE id = ?').bind(c.access, c.id),
    )
    if (person.email) {
      stmts.push(
        db
          .prepare(
            `UPDATE submission_authors SET access = ?1 WHERE email = ?2 AND submission_id IN (
               SELECT id FROM submissions WHERE preprint_id = ?3
                 AND state IN ('draft', 'pending', 'revisions_requested'))`,
          )
          .bind(c.access, person.email, preprintId),
      )
    }
  }
  if (stmts.length) await db.batch(stmts)
  return (await preprintPeople(db, preprintId))!.people
}

/**
 * Co-authors' accounts. A submitter lists each author with an email; when a
 * person signs in with a KF account whose verified email is one of those, their rows become
 * theirs (`user_id`), and with it the access the submitter gave them (access.ts) and the ORCID
 * iD their account verified. An unverified address never claims a row.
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

/**
 * The author page made for a co-author before they had an account: publishing gives each author
 * without one a `people` row, and claiming their rows later doesn't reach it. Linked when it is
 * unambiguous: the account has no page yet, exactly one page of a native preprint names them, and
 * every author entry pointing at that page is theirs (no other submitter listed someone else
 * there). Their verified ORCID iD goes on it unless another page has it. Returns the page linked.
 */
export async function linkAuthorPage(db: D1Database, user: Claimant): Promise<string | null> {
  const { results } = await db
    .prepare(
      `SELECT DISTINCT sa.person_id AS id FROM submission_authors sa
       JOIN submissions s ON s.id = sa.submission_id AND s.source = 'native'
       JOIN people pe ON pe.id = sa.person_id AND pe.user_id IS NULL
       WHERE sa.user_id = ?1 AND sa.person_id NOT LIKE 'osf:%'
         AND NOT EXISTS (SELECT 1 FROM people mine WHERE mine.user_id = ?1)
         AND NOT EXISTS (SELECT 1 FROM submission_authors x
                         WHERE x.person_id = sa.person_id AND x.user_id IS NOT ?1)
       LIMIT 2`,
    )
    .bind(user.id)
    .all<{ id: string }>()
  if (results.length !== 1) return null
  const id = results[0]!.id
  const orcid = user.orcidVerified ? user.orcid : null
  const takesOrcid = `orcid IS NULL AND ?2 IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM people o WHERE o.orcid = ?2)`
  const r = await db
    .prepare(
      `UPDATE people SET user_id = ?1,
         orcid = CASE WHEN ${takesOrcid} THEN ?2 ELSE orcid END,
         orcid_verified = CASE WHEN ${takesOrcid} THEN 1 ELSE orcid_verified END
       WHERE id = ?3 AND user_id IS NULL`,
    )
    .bind(user.id, orcid, id)
    .run()
  return r.meta.changes ? id : null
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

/**
 * The contributors of a preprint with no version made here, from OSF's permissions
 * (`preprint_permissions`), in author order: an `admin` has full access, `write` can edit, `read`
 * can view. Keyed by catalog person, so the access reaches whoever claims that OSF account.
 */
export async function osfPreprintPeople(
  db: D1Database,
  preprintId: string,
): Promise<PreprintPerson[]> {
  const { results } = await db
    .prepare(
      `SELECT pe.id, pe.name, pp.permission, pe.user_id AS userId
       FROM preprint_permissions pp
       JOIN people pe ON pe.id = pp.person_id
       LEFT JOIN preprint_authors pa ON pa.preprint_id = pp.preprint_id AND pa.person_id = pe.id
       WHERE pp.preprint_id = ?
       ORDER BY pa.position IS NULL, pa.position, pe.name`,
    )
    .bind(preprintId)
    .all<{ id: string; name: string; permission: string; userId: string | null }>()
  return results.map((r) => ({
    id: r.id,
    name: r.name,
    email: null,
    access: r.permission === 'read' ? 'view' : 'edit',
    submitter: false,
    admin: r.permission === 'admin',
    signedIn: !!r.userId,
  }))
}

/**
 * Change OSF contributors' access to a preprint with no version made here: `edit` is OSF's
 * `write`, `view` its `read`. Admins stay admins. Until the cutover the OSF sync rewrites these
 * rows whenever OSF changes the preprint.
 */
export async function setOsfAccess(
  db: D1Database,
  preprintId: string,
  changes: { id: string; access: 'edit' | 'view' }[],
): Promise<PreprintPerson[]> {
  const current = await osfPreprintPeople(db, preprintId)
  const byId = new Map(current.map((p) => [p.id, p]))
  const stmts: D1PreparedStatement[] = []
  for (const c of changes) {
    const person = byId.get(c.id)
    if (!person) throw new HttpError(422, 'That person is not a contributor to this preprint.')
    if (person.admin || person.access === c.access) continue
    stmts.push(
      db
        .prepare(
          'UPDATE preprint_permissions SET permission = ? WHERE preprint_id = ? AND person_id = ?',
        )
        .bind(c.access === 'edit' ? 'write' : 'read', preprintId, c.id),
    )
  }
  if (stmts.length) await db.batch(stmts)
  return osfPreprintPeople(db, preprintId)
}

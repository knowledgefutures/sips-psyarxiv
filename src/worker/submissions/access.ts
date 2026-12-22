/**
 * Who may act on a submission and on a posted preprint as its author.
 *
 * A submission: its submitter, and each co-author given access on the Authors step (SIPS,
 * 2026-12-02) once they have signed in with the email on their row (coauthors.ts). `edit` may do
 * what the submitter may; `view` sees it once it has been submitted, with no actions.
 *
 * A posted preprint: the person who submitted it; the co-authors on its latest accepted
 * submission, by their access there (`edit` as `write`, `view` as `read`, and that submission's
 * own submitter as `write`); and anyone who could edit it on OSF: a
 * claimed catalog person (`people.user_id`, osf-claim.ts) carries their OSF permission from
 * `preprint_permissions`. `admin` and `write` may add versions, request a withdrawal, set the
 * journal DOI and change co-authors' access; `read` sees it under My preprints with no actions.
 * The best of these counts, so changing someone's access changes each (`setPreprintAccess`).
 */
import { isModerator, type Role } from '~/shared/roles'
import type { PreprintAuthorView } from '~/shared/submission'

export type PreprintRole = 'submitter' | 'admin' | 'write' | 'read'

export const MANAGES: readonly PreprintRole[] = ['submitter', 'admin', 'write']

export type SubmissionRole = 'submitter' | 'edit' | 'view'

const RANK = `CASE r WHEN 'admin' THEN 0 WHEN 'write' THEN 1 ELSE 2 END`

/** A user's OSF permission on a preprint. `u` is the user, `p` the preprint, as SQL. */
const osfPermission = (u: string, p: string) => `(SELECT pp.permission FROM people pe
  JOIN preprint_permissions pp ON pp.person_id = pe.id
  WHERE pe.user_id = ${u} AND pp.preprint_id = ${p}
  ORDER BY CASE pp.permission WHEN 'admin' THEN 0 WHEN 'write' THEN 1 ELSE 2 END LIMIT 1)`

/** The latest accepted submission of a preprint, as SQL. */
const latestAccepted = (p: string) => `(SELECT s.id FROM submissions s
  WHERE s.preprint_id = ${p} AND s.state = 'accepted' ORDER BY s.version DESC LIMIT 1)`

/** A user's access as a co-author on the preprint's latest accepted submission, as a role. */
const coauthorRole = (u: string, p: string) => `(SELECT CASE
    WHEN count(*) = 0 THEN NULL
    WHEN max(sa.access = 'edit' OR sa.user_id = s.submitter_id) = 1 THEN 'write'
    ELSE 'read' END
  FROM submission_authors sa JOIN submissions s ON s.id = sa.submission_id
  WHERE sa.user_id = ${u} AND sa.submission_id = ${latestAccepted(p)})`

/** The best of a user's roles on a preprint, `p` the preprint as SQL. */
const roleSql = (u: string, p: string, submitter: string) => `CASE WHEN ${submitter} = ${u}
  THEN 'submitter' ELSE (SELECT r FROM (
    SELECT ${osfPermission(u, p)} AS r UNION ALL SELECT ${coauthorRole(u, p)} AS r
  ) WHERE r IS NOT NULL ORDER BY ${RANK} LIMIT 1) END`

export async function preprintRole(
  db: D1Database,
  userId: string,
  preprintId: string,
): Promise<PreprintRole | null> {
  const r = await db
    .prepare(
      `SELECT ${roleSql('?1', '?2', 'p.submitter_id')} AS role FROM preprints p WHERE p.id = ?2`,
    )
    .bind(userId, preprintId)
    .first<{ role: PreprintRole | null }>()
  return r?.role ?? null
}

export async function managesPreprint(
  db: D1Database,
  userId: string,
  preprintId: string,
): Promise<boolean> {
  const role = await preprintRole(db, userId, preprintId)
  return !!role && MANAGES.includes(role)
}

/**
 * Whether this user may cancel a new version someone else started: only one can be open, so an
 * unfinished one holds up the rest. The preprint's submitter and OSF admins, and moderators.
 */
export async function mayCancelVersion(
  db: D1Database,
  user: { id: string; role: Role },
  preprintId: string,
): Promise<boolean> {
  if (isModerator(user.role)) return true
  const role = await preprintRole(db, user.id, preprintId)
  return role === 'submitter' || role === 'admin'
}

/**
 * My preprints: the user's own, those their claimed OSF people could see on OSF, and those they
 * are a co-author of on the latest accepted submission, each with the user's role. `?1` is the
 * user.
 */
export const MY_PREPRINTS_WHERE = `(p.submitter_id = ?1 OR p.id IN (
  SELECT pp.preprint_id FROM people pe JOIN preprint_permissions pp ON pp.person_id = pe.id
  WHERE pe.user_id = ?1) OR p.id IN (
  SELECT s.preprint_id FROM submission_authors sa JOIN submissions s ON s.id = sa.submission_id
  WHERE sa.user_id = ?1 AND s.state = 'accepted' AND s.preprint_id IS NOT NULL
    AND s.id = ${latestAccepted('s.preprint_id')}))`

export const MY_ROLE = roleSql('?1', 'p.id', 'p.submitter_id')

/**
 * One preprint as My preprints lists it for this user, for the author bar on its public page:
 * their role, and any open new version or withdrawal request. One statement; `{ role: null }`
 * when they are not an author of it.
 */
export async function authorView(
  db: D1Database,
  userId: string,
  preprintId: string,
): Promise<PreprintAuthorView> {
  const r = await db
    .prepare(
      `SELECT p.state, ${roleSql('?1', 'p.id', 'p.submitter_id')} AS role,
         (SELECT s.id FROM submissions s WHERE s.preprint_id = p.id
            AND s.state IN ('draft', 'pending', 'revisions_requested') LIMIT 1) AS openSubmissionId,
         (SELECT s.submitter_id = ?1 OR EXISTS (SELECT 1 FROM submission_authors sa
              WHERE sa.submission_id = s.id AND sa.user_id = ?1 AND sa.access = 'edit')
            FROM submissions s WHERE s.preprint_id = p.id
            AND s.state IN ('draft', 'pending', 'revisions_requested') LIMIT 1) AS openSubmissionMine,
         (SELECT json_object('id', w.id, 'state', w.state, 'createdAt', w.created_at,
            'mine', w.requester_id = ?1)
            FROM withdrawal_requests w WHERE w.preprint_id = p.id
            ORDER BY w.created_at DESC LIMIT 1) AS withdrawal
       FROM preprints p WHERE p.id = ?2`,
    )
    .bind(userId, preprintId)
    .first<{
      state: 'published' | 'withdrawn'
      role: PreprintRole | null
      openSubmissionId: string | null
      openSubmissionMine: number | null
      withdrawal: string | null
    }>()
  if (!r?.role) return { role: null }
  const w = r.withdrawal ? JSON.parse(r.withdrawal) : null
  return {
    role: r.role,
    state: r.state,
    openSubmissionId: r.openSubmissionId,
    openSubmissionMine: !!r.openSubmissionMine,
    withdrawal: w ? { ...w, mine: !!w.mine } : null,
  }
}

/**
 * A user's role on a submission: its submitter, or their access as a co-author. A `view`
 * co-author sees it only once it has been submitted; a draft is the submitter's and editors'.
 */
export async function submissionRole(
  db: D1Database,
  userId: string,
  submissionId: string,
): Promise<SubmissionRole | null> {
  const r = await db
    .prepare(
      `SELECT CASE WHEN s.submitter_id = ?1 THEN 'submitter' ELSE (
         SELECT CASE WHEN max(sa.access = 'edit') = 1 THEN 'edit'
           WHEN count(*) > 0 AND s.submitted_at IS NOT NULL THEN 'view' END
         FROM submission_authors sa WHERE sa.submission_id = s.id AND sa.user_id = ?1) END AS role
       FROM submissions s WHERE s.id = ?2 AND s.source = 'native'`,
    )
    .bind(userId, submissionId)
    .first<{ role: SubmissionRole | null }>()
  return r?.role ?? null
}

/**
 * The submissions a user is a co-author of (not the submitter), with their access: every one
 * they may edit, and the submitted ones they may view. `?1` is the user.
 */
export const COAUTHOR_SUBMISSIONS = `SELECT s.id, CASE WHEN max(sa.access = 'edit') = 1 THEN 'edit'
    ELSE 'view' END AS role
  FROM submission_authors sa JOIN submissions s ON s.id = sa.submission_id
  WHERE sa.user_id = ?1 AND s.submitter_id != ?1 AND s.source = 'native'
  GROUP BY s.id
  HAVING max(sa.access = 'edit') = 1 OR s.submitted_at IS NOT NULL`

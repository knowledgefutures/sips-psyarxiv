/**
 * Who may act on a posted preprint as its author: the person who submitted it, and anyone who
 * could edit it on OSF (beta feedback #128, #146). On OSF a preprint's contributors were `admin`,
 * `write` or `read`; a claimed catalog person (`people.user_id`, osf-claim.ts) carries their
 * permission from `preprint_permissions`. `admin` and `write` may add versions, request a
 * withdrawal and set the journal DOI; `read` sees it under My preprints with no actions.
 */
export type PreprintRole = 'submitter' | 'admin' | 'write' | 'read'

export const MANAGES: readonly PreprintRole[] = ['submitter', 'admin', 'write']

/** The SQL for a user's OSF permission on a preprint, `?1` the user and `?2` the preprint. */
const PERMISSION = `(SELECT pp.permission FROM people pe
  JOIN preprint_permissions pp ON pp.person_id = pe.id
  WHERE pe.user_id = ?1 AND pp.preprint_id = ?2
  ORDER BY CASE pp.permission WHEN 'admin' THEN 0 WHEN 'write' THEN 1 ELSE 2 END LIMIT 1)`

export async function preprintRole(
  db: D1Database,
  userId: string,
  preprintId: string,
): Promise<PreprintRole | null> {
  const r = await db
    .prepare(
      `SELECT CASE WHEN p.submitter_id = ?1 THEN 'submitter' ELSE ${PERMISSION} END AS role
       FROM preprints p WHERE p.id = ?2`,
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
 * My preprints: the user's own, and those their claimed OSF people could see on OSF, each with
 * the user's role. `?1` is the user.
 */
export const MY_PREPRINTS_WHERE = `(p.submitter_id = ?1 OR p.id IN (
  SELECT pp.preprint_id FROM people pe JOIN preprint_permissions pp ON pp.person_id = pe.id
  WHERE pe.user_id = ?1))`

export const MY_ROLE = `CASE WHEN p.submitter_id = ?1 THEN 'submitter' ELSE (
  SELECT pp.permission FROM people pe JOIN preprint_permissions pp ON pp.person_id = pe.id
  WHERE pe.user_id = ?1 AND pp.preprint_id = p.id
  ORDER BY CASE pp.permission WHEN 'admin' THEN 0 WHEN 'write' THEN 1 ELSE 2 END LIMIT 1) END`

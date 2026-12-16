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
  /** The account's name, to tell which waiting rows are this person (`samePerson`). */
  name?: string | null
}

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const words = (s: string | null | undefined) =>
  fold(s ?? '')
    .split(/[\s\-.,'’]+/)
    .filter(Boolean)

interface Names {
  name?: string | null
  given_name?: string | null
  family_name?: string | null
}

/** A row's surname and the first letter of its given name, as far as it says. */
function partsOf(n: Names): { surname: string | null; initial: string | null } {
  const all = words(n.name)
  const family = words(n.family_name)
  const surname = family.at(-1) ?? (all.length ? all.at(-1)! : null)
  const given = words(n.given_name)[0] ?? (family.length ? null : all.length > 1 ? all[0]! : null)
  return { surname, initial: given ? given[0]! : null }
}

/**
 * Whether `row` names the same person as `other`, as far as names can say: its surname is one of
 * `other`'s names, whole ("Sodoma" in "Adéla Sodoma", "Falben" in "Hanna Falbén", never "Lee" in
 * "Kathleen"), at least two letters, and the first letters of their given names agree when both
 * give one ("Wei Wang" is not "Min Wang"). One address can reach rows of different people (a
 * shared lab inbox, a mistyped address): rows that disagree are not one person.
 */
export function samePerson(row: Names, other: Names): boolean {
  const a = partsOf(row)
  if (!a.surname || a.surname.length < 2) return false
  const theirs = new Set([
    ...words(other.name),
    ...words(other.given_name),
    ...words(other.family_name),
  ])
  if (!theirs.has(a.surname)) return false
  const b = partsOf(other)
  return !a.initial || !b.initial || a.initial === b.initial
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
        // One entry per account on a submission: not one listed by an address that is on it
        // twice, nor one where the account already is (a submitter who typed their own address
        // for a co-author), or two authors would be one person.
        `UPDATE submission_authors SET user_id = ?1
         WHERE email = ?2 AND user_id IS NULL
           AND submission_id IN (SELECT id FROM submissions WHERE source = 'native')
           AND NOT EXISTS (SELECT 1 FROM submission_authors o
                           WHERE o.submission_id = submission_authors.submission_id
                             AND o.id != submission_authors.id
                             AND (o.user_id = ?1 OR o.email = ?2))`,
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
 * The catalog people (`people` rows) that publishing made for this person before their author
 * entries were theirs: an author with no account gets a row of their own, which nothing pointed
 * at an account. A row is adopted when
 *
 * - it is of native preprints (OSF people are claimed through OSF, osf-claim.ts),
 * - every author entry pointing at it is theirs (no other submitter listed someone else on it),
 * - none of those submissions lists them twice.
 *
 * The account keeps one row: the row it already has, or else one of these, preferring one whose
 * surname is in the account's name. That row takes the others whose surname agrees with its own:
 * their preprints' and versions' author rows and entries point at it, they are deleted, and an
 * event on the account records what moved, so a wrong merge can be undone. Only `person_id`
 * moves; what each version printed stays as accepted. A row with another surname is left for an
 * admin: one address can reach two people (a shared lab inbox, a mistyped address), and merging
 * deleted one of them. A row whose preprint has a version whose accept can still be undone (its
 * DOI not yet sent) is not merged yet, since undoing restores the author list by person id
 * (unpublish.ts); a later sign-in does it. A row it takes on gets the account's verified ORCID
 * iD only when its surname is in the account's name, and unless another row has it. An account
 * with several rows already (more than one OSF identity) is left to an admin.
 */
export async function adoptPeople(
  db: D1Database,
  user: Claimant,
): Promise<{ person: string; merged: string[] } | null> {
  const { results: orphans } = await db
    .prepare(
      `SELECT DISTINCT pe.id, pe.name, pe.given_name, pe.family_name,
         EXISTS (SELECT 1 FROM version_authors va
                 JOIN preprint_versions pv ON pv.id = va.version_id
                 JOIN version_dois vd ON vd.preprint_id = pv.preprint_id
                 WHERE va.person_id = pe.id
                   AND vd.doi IS NULL AND vd.mint_request IS NULL AND vd.deposit_id IS NULL)
           AS undoable
       FROM submission_authors sa
       JOIN submissions s ON s.id = sa.submission_id AND s.source = 'native'
       JOIN people pe ON pe.id = sa.person_id AND pe.user_id IS NULL
       WHERE sa.user_id = ?1 AND sa.person_id NOT LIKE 'osf:%'
         AND NOT EXISTS (SELECT 1 FROM submission_authors x
                         WHERE x.person_id = sa.person_id AND x.user_id IS NOT ?1)
         AND NOT EXISTS (SELECT 1 FROM submission_authors x
                         JOIN submission_authors y ON y.submission_id = x.submission_id
                           AND y.id != x.id AND y.user_id = ?1
                         WHERE x.person_id = sa.person_id)
       ORDER BY pe.id`,
    )
    .bind(user.id)
    .all<PersonName & { id: string; undoable: number }>()
  if (!orphans.length) return null
  const { results: owned } = await db
    .prepare('SELECT id, name, given_name, family_name FROM people WHERE user_id = ? LIMIT 2')
    .bind(user.id)
    .all<PersonName & { id: string }>()
  if (owned.length > 1) return null

  const account = { name: user.name ?? '' }
  const stmts: D1PreparedStatement[] = []
  let keep = owned[0]
  if (!keep) {
    keep = orphans.find((o) => samePerson(o, account)) ?? orphans[0]!
    const orcid = user.orcidVerified && samePerson(keep, account) ? user.orcid : null
    const takesOrcid = `orcid IS NULL AND ?2 IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM people o WHERE o.orcid = ?2)`
    stmts.push(
      db
        .prepare(
          `UPDATE people SET user_id = ?1,
             orcid = CASE WHEN ${takesOrcid} THEN ?2 ELSE orcid END,
             orcid_verified = CASE WHEN ${takesOrcid} THEN 1 ELSE orcid_verified END
           WHERE id = ?3 AND user_id IS NULL`,
        )
        .bind(user.id, orcid, keep.id),
    )
  }
  const person = keep.id
  const into = keep
  const mergeable = orphans.filter((o) => o.id !== person && !o.undoable && samePerson(o, into))
  const merged = mergeable.map((o) => o.id)
  if (merged.length) {
    // What moves, read by the same batch that moves it, so the record is exactly what changed.
    const ids = JSON.stringify(merged)
    const inMerged = 'IN (SELECT value FROM json_each(?2))'
    stmts.push(
      db
        .prepare(
          `INSERT INTO events (id, entity_type, entity_id, actor_id, kind, data)
           SELECT ?1, 'user', ?3, ?3, 'people_merged', json_object(
             'into', ?4,
             'people', (SELECT json_group_array(json_object('id', id, 'name', name,
                 'given_name', given_name, 'family_name', family_name, 'orcid', orcid,
                 'orcid_verified', orcid_verified, 'affiliation', affiliation,
                 'osf_created_at', osf_created_at, 'profile', profile))
               FROM people WHERE id ${inMerged}),
             'preprintAuthors', (SELECT json_group_array(json_object('preprint_id', preprint_id,
                 'person_id', person_id)) FROM preprint_authors WHERE person_id ${inMerged}),
             'versionAuthors', (SELECT json_group_array(json_object('version_id', version_id,
                 'position', position, 'person_id', person_id))
               FROM version_authors WHERE person_id ${inMerged}),
             'submissionAuthors', (SELECT json_group_array(json_object('id', id,
                 'person_id', person_id)) FROM submission_authors WHERE person_id ${inMerged}))`,
        )
        .bind(crypto.randomUUID(), ids, user.id, person),
    )
  }
  for (const id of merged) {
    for (const table of ['preprint_authors', 'version_authors', 'submission_authors'])
      stmts.push(
        db.prepare(`UPDATE ${table} SET person_id = ? WHERE person_id = ?`).bind(person, id),
      )
    stmts.push(db.prepare('DELETE FROM people WHERE id = ? AND user_id IS NULL').bind(id))
  }
  if (!stmts.length) return null
  await db.batch(stmts)
  return { person, merged }
}

interface PersonName {
  name: string
  given_name: string | null
  family_name: string | null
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

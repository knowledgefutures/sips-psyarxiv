/**
 * Co-authors' accounts. A submitter lists each author with an email; when a
 * person signs in with a KF account whose verified email is one of those, their rows become
 * theirs (`user_id`), and with it the access the submitter gave them (access.ts) and the ORCID
 * iD their account verified. An unverified address never claims a row.
 *
 * Only the rows of submissions made here: OSF history has its own people and permissions.
 */
import type { Role } from '~/shared/roles'
import type { PreprintPeopleList, PreprintPerson } from '~/shared/submission'

import { HttpError, now } from '../http'
import { managesPreprint, mayCancelVersion } from './access'
import { shownEmail } from './author-links'

/** The latest accepted submission made here of the preprint `?1`, as SQL. */
const LATEST_NATIVE = `(SELECT id FROM submissions
  WHERE preprint_id = ?1 AND state = 'accepted' AND source = 'native'
  ORDER BY version DESC LIMIT 1)`

export interface Claimant {
  id: string
  email: string
  orcid: string | null
  orcidVerified: boolean
  /** The account's name, to tell which waiting rows are this person (`sameName`). */
  name?: string | null
}

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const words = (s: string | null | undefined) =>
  fold(s ?? '')
    .split(/[\s\-.,'’]+/)
    .filter(Boolean)

/**
 * Whether two rows carry the same name, whole: case, accents and punctuation aside ("Adéla
 * Sodoma" is "Adela Sodoma", "Jean-Luc" is "Jean Luc"), nothing else. Matching here is automatic,
 * at sign-in, with nobody to check it: two pages left for one person can be joined later, but two
 * people made one (a shared lab inbox, a mistyped address) lose a page. So "K. Smith" and
 * "Kathleen Smith" stay apart.
 */
export function sameName(a: { name?: string | null }, b: { name?: string | null }): boolean {
  const x = words(a.name).join(' ')
  return x !== '' && x === words(b.name).join(' ')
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
 * The account keeps one row: the row it already has, or else one of these, preferring one with
 * the account's name (`sameName`). That row takes the others with exactly its name: their
 * preprints' and versions' author rows and entries point at it, they are deleted, and an event on
 * the account records what moved, so a wrong merge can be undone. Only `person_id` moves; what
 * each version printed stays as accepted. A row under any other name, a variant of theirs
 * included, is left for an admin: one address can reach two people (a shared lab inbox, a
 * mistyped address), and merging deleted one of them. A row whose preprint has a version whose
 * accept can still be undone (its DOI not yet sent) is not merged yet, since undoing restores the
 * author list by person id (unpublish.ts); a later sign-in does it. A row it takes on gets the
 * account's verified ORCID iD only when it has the account's name, and unless another row has it.
 * An account with several rows already (more than one OSF identity) is left to an admin.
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
    keep = orphans.find((o) => sameName(o, account)) ?? orphans[0]!
    const orcid = user.orcidVerified && sameName(keep, account) ? user.orcid : null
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
  const mergeable = orphans.filter((o) => o.id !== person && !o.undoable && sameName(o, into))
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

/** A person in the panel, with every place their access is kept. */
interface AccessEntry {
  person: Omit<PreprintPerson, 'email'>
  /** Their row on the latest accepted submission; null when only OSF's permissions name them. */
  authorRow: string | null
  /** Their catalog people in `preprint_permissions`. */
  osfPeople: string[]
  /** The account their author row is tied to. */
  accountId: string | null
  userIds: string[]
  email: string | null
  personId: string | null
}

/**
 * Everyone with access to a posted preprint: the authors of its latest version made here, then
 * the OSF contributors not on it, in author order. Access is the best each has, as access.ts
 * reads it, so someone who may edit through OSF never shows as "can view".
 */
async function accessEntries(
  db: D1Database,
  preprintId: string,
): Promise<{ source: PreprintPeopleList['source']; entries: AccessEntry[] }> {
  const [subs, authors, permissions] = await db.batch([
    db
      .prepare(
        `SELECT s.id, s.submitter_id AS submitterId, p.submitter_id AS ownerId
         FROM preprints p LEFT JOIN submissions s ON s.id = ${LATEST_NATIVE} WHERE p.id = ?1`,
      )
      .bind(preprintId),
    db
      .prepare(
        `SELECT id, name, email, access, user_id AS userId, person_id AS personId
         FROM submission_authors WHERE submission_id = ${LATEST_NATIVE} ORDER BY position`,
      )
      .bind(preprintId),
    db
      .prepare(
        `SELECT pe.id, pe.name, pp.permission, pe.user_id AS userId
         FROM preprint_permissions pp
         JOIN people pe ON pe.id = pp.person_id
         LEFT JOIN preprint_authors pa ON pa.preprint_id = pp.preprint_id AND pa.person_id = pe.id
         WHERE pp.preprint_id = ?
         ORDER BY pa.position IS NULL, pa.position, pe.name`,
      )
      .bind(preprintId),
  ])
  const sub = subs!.results[0] as
    | { id: string | null; submitterId: string | null; ownerId: string | null }
    | undefined
  const rows = authors!.results as {
    id: string
    name: string
    email: string | null
    access: string
    userId: string | null
    personId: string | null
  }[]
  const osf = permissions!.results as {
    id: string
    name: string
    permission: string
    userId: string | null
  }[]
  const listed = new Set<string>()
  const entries: AccessEntry[] = rows.map((r) => {
    // The same account, or while either has none, the same catalog person.
    const held = osf.filter((o) =>
      r.userId && o.userId ? o.userId === r.userId : o.id === r.personId,
    )
    for (const o of held) listed.add(o.id)
    return {
      person: {
        id: r.id,
        name: r.name,
        access: r.access === 'edit' || held.some((o) => o.permission !== 'read') ? 'edit' : 'view',
        submitter: !!r.userId && (r.userId === sub?.submitterId || r.userId === sub?.ownerId),
        admin: held.some((o) => o.permission === 'admin'),
        signedIn: !!r.userId,
      },
      authorRow: r.id,
      osfPeople: held.map((o) => o.id),
      accountId: r.userId,
      userIds: [r.userId, ...held.map((o) => o.userId)].filter((u): u is string => !!u),
      email: r.email,
      personId: r.personId,
    }
  })
  for (const o of osf) {
    if (listed.has(o.id)) continue
    entries.push({
      person: {
        id: o.id,
        name: o.name,
        access: o.permission === 'read' ? 'view' : 'edit',
        submitter: !!o.userId && o.userId === sub?.ownerId,
        admin: o.permission === 'admin',
        signedIn: !!o.userId,
      },
      authorRow: null,
      osfPeople: [o.id],
      accountId: o.userId,
      userIds: o.userId ? [o.userId] : [],
      email: null,
      personId: o.id,
    })
  }
  return { source: sub?.id ? 'native' : 'osf', entries }
}

/**
 * The people panel as `readerId` sees it: `native` once a version was made here, `osf` while OSF's
 * permissions are all there is.
 */
export async function preprintPeople(
  db: D1Database,
  preprintId: string,
  readerId: string,
): Promise<Pick<PreprintPeopleList, 'source' | 'people'>> {
  const { source, entries } = await accessEntries(db, preprintId)
  return {
    source,
    people: entries.map((e) => ({
      ...e.person,
      ...shownEmail({ email: e.email, userId: e.accountId }, readerId),
    })),
  }
}

/**
 * Change people's access to a posted preprint, everywhere it is kept: their row on the latest
 * accepted submission, their OSF permission (`edit` is OSF's `write`, `view` its `read`), and
 * their row on an open new version, so the change outlives that version. Someone who can no
 * longer update the preprint has the new version they started canceled, so while one is open only
 * they and whoever may cancel it can lower them. Submitters and OSF's admins keep full access.
 * Until the cutover the OSF sync leaves preprints changed here alone.
 */
export async function setPreprintAccess(
  db: D1Database,
  preprintId: string,
  changes: { id: string; access: 'edit' | 'view' }[],
  actor: { id: string; role: Role },
): Promise<PreprintPerson[]> {
  const { entries } = await accessEntries(db, preprintId)
  const byId = new Map(entries.map((e) => [e.person.id, e]))
  const stmts: D1PreparedStatement[] = []
  const lowered: string[] = []
  for (const { id, access } of changes) {
    const e = byId.get(id)
    if (!e) throw new HttpError(422, 'That person is not on the latest version of this preprint.')
    if (e.person.submitter || e.person.admin || e.person.access === access) continue
    if (e.authorRow) {
      stmts.push(
        db
          .prepare('UPDATE submission_authors SET access = ? WHERE id = ?')
          .bind(access, e.authorRow),
      )
    }
    if (access === 'view' || !e.authorRow) {
      stmts.push(
        db
          .prepare(
            `UPDATE preprint_permissions SET permission = ?
             WHERE preprint_id = ? AND person_id IN (SELECT value FROM json_each(?))`,
          )
          .bind(access === 'edit' ? 'write' : 'read', preprintId, JSON.stringify(e.osfPeople)),
      )
    }
    stmts.push(
      db
        .prepare(
          `UPDATE submission_authors SET access = ?1
           WHERE submission_id IN (SELECT id FROM submissions WHERE preprint_id = ?2 AND ${OPEN})
             AND (user_id IN (SELECT value FROM json_each(?3))
               OR ((?3 = '[]' OR user_id IS NULL) AND (email = ?4 OR person_id = ?5)))`,
        )
        .bind(access, preprintId, JSON.stringify(e.userIds), e.email, e.personId),
    )
    if (access === 'view') lowered.push(...e.userIds)
  }
  const others = lowered.filter((u) => u !== actor.id)
  if (others.length && !(await mayCancelVersion(db, actor, preprintId))) {
    const open = await db
      .prepare(
        `SELECT 1 FROM submissions WHERE preprint_id = ? AND ${OPEN}
           AND submitter_id IN (SELECT value FROM json_each(?)) LIMIT 1`,
      )
      .bind(preprintId, JSON.stringify(others))
      .first()
    if (open) {
      throw new HttpError(
        409,
        'They have an update of this preprint in progress. Its submitter, its OSF admins, or a moderator can cancel that first.',
      )
    }
  }
  if (stmts.length) await db.batch(stmts)
  for (const userId of new Set(lowered)) {
    if (!(await managesPreprint(db, userId, preprintId)))
      await cancelOpenVersion(db, preprintId, userId, actor.id)
  }
  return (await preprintPeople(db, preprintId, actor.id)).people
}

const OPEN = `state IN ('draft', 'pending', 'revisions_requested')`

/** Cancel the open new version `submitterId` started of a preprint, if there is one. */
async function cancelOpenVersion(
  db: D1Database,
  preprintId: string,
  submitterId: string,
  actorId: string,
): Promise<void> {
  const theirs = `preprint_id = ?1 AND submitter_id = ?2 AND ${OPEN}`
  await db.batch([
    db
      .prepare(
        `INSERT INTO events (id, entity_type, entity_id, actor_id, kind, from_state, to_state,
           public_message)
         SELECT lower(hex(randomblob(16))), 'submission', id, ?3, 'canceled', state, 'canceled', ?4
         FROM submissions WHERE ${theirs}`,
      )
      .bind(
        preprintId,
        submitterId,
        actorId,
        'Canceled because your access to this preprint was changed to view only.',
      ),
    db
      .prepare(
        `UPDATE submissions SET state = 'canceled', claimed_by = NULL, claimed_at = NULL,
           updated_at = ?3 WHERE ${theirs}`,
      )
      .bind(preprintId, submitterId, now()),
  ])
}

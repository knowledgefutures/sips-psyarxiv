/**
 * A new version's draft starts as a copy of the version before it, as it was made public
 * (schema `preprint_versions`): its license, statements, keywords, language and subjects, and
 * its authors as printed (names, ORCID iDs, affiliations, ROR ids, catalog people). Emails and
 * accounts are not part of a version; they come from the submission it was accepted from, when
 * it was accepted here, matched by catalog person. The title and abstract are the latest
 * version's on the preprint row, and the journal article is the work's.
 *
 * A version imported from OSF before versions kept their own has only the preprint row to copy:
 * its authors' names and ORCID iDs, with the submitter's own affiliation and email from their
 * account.
 */
import { HAS_OWN_RECORD } from '../catalog/own-record'
import type { UserRow } from '../env'

interface PreviousAuthor {
  name: string
  given_name: string | null
  family_name: string | null
  email: string | null
  orcid: string | null
  affiliation: string | null
  affiliation_ror: string | null
  user_id: string | null
  person_id: string | null
}

/** What a version and the preprint row both carry, copied as is. */
const COPIED = [
  'license_id',
  'has_coi',
  'coi_statement',
  'data_status',
  'data_links',
  'prereg_status',
  'prereg_links',
  'materials_status',
  'materials_links',
  'tags',
  'language',
]

/** The preprint's latest version, when it has its own metadata to copy. */
export async function previousVersion(
  db: D1Database,
  preprintId: string,
): Promise<{ id: string; submission_id: string | null } | null> {
  return db
    .prepare(
      `SELECT pv.id, pv.submission_id FROM preprints p
       JOIN preprint_versions pv ON pv.preprint_id = p.id AND pv.version = p.current_version
       WHERE p.id = ? AND ${HAS_OWN_RECORD()}`,
    )
    .bind(preprintId)
    .first<{ id: string; submission_id: string | null }>()
}

/**
 * Write the draft `id` for a new version of `preprintId`, started by `user`, the preprint's
 * submitter. The caller checks they may.
 */
export async function startNewVersion(
  db: D1Database,
  preprintId: string,
  user: Pick<UserRow, 'id' | 'email' | 'orcid' | 'affiliation'> &
    Partial<Pick<UserRow, 'givenName' | 'familyName'>>,
  id: string,
): Promise<{ from: string | null }> {
  const prev = await previousVersion(db, preprintId)
  const stmts: D1PreparedStatement[] = []
  let authors: PreviousAuthor[]
  const into = `INSERT INTO submissions (id, preprint_id, submitter_id, title, abstract,
    ${COPIED.join(', ')}, publication_doi)`
  if (prev) {
    stmts.push(
      db
        .prepare(
          `${into} SELECT ?, p.id, ?, p.title, coalesce(p.abstract, ''),
             ${COPIED.map((c) => `v.${c}`).join(', ')}, p.publication_doi
           FROM preprints p, preprint_versions v WHERE p.id = ? AND v.id = ?`,
        )
        .bind(id, user.id, preprintId, prev.id),
      // Supplements are a version's only (#159), so not among COPIED, which also reads preprints.
      db
        .prepare(
          `UPDATE submissions SET supplement_links =
             (SELECT supplement_links FROM preprint_versions WHERE id = ?) WHERE id = ?`,
        )
        .bind(prev.id, id),
      db
        .prepare(
          `INSERT INTO submission_subjects (submission_id, subject_id)
           SELECT ?, subject_id FROM version_subjects WHERE version_id = ?`,
        )
        .bind(id, prev.id),
    )
    // Each author's email and account from the submission the version was accepted from (the
    // same catalog person), else the account their catalog person is claimed by.
    ;({ results: authors } = await db
      .prepare(
        `SELECT a.name, a.given_name, a.family_name, sa.email, a.orcid, a.affiliation,
           a.affiliation_ror, coalesce(sa.user_id, pe.user_id) AS user_id, a.person_id
         FROM version_authors a
         LEFT JOIN people pe ON pe.id = a.person_id
         LEFT JOIN submission_authors sa ON sa.id = (
           SELECT x.id FROM submission_authors x
           WHERE x.submission_id = ? AND x.person_id = a.person_id
           ORDER BY x.position LIMIT 1)
         WHERE a.version_id = ? ORDER BY a.position`,
      )
      .bind(prev.submission_id, prev.id)
      .all<PreviousAuthor>())
  } else {
    stmts.push(
      db
        .prepare(
          `${into} SELECT ?, id, ?, title, coalesce(abstract, ''), ${COPIED.join(', ')},
             publication_doi
           FROM preprints WHERE id = ?`,
        )
        .bind(id, user.id, preprintId),
      db
        .prepare(
          `INSERT INTO submission_subjects (submission_id, subject_id)
           SELECT ?, subject_id FROM preprint_subjects WHERE preprint_id = ?`,
        )
        .bind(id, preprintId),
    )
    ;({ results: authors } = await db
      .prepare(
        `SELECT pe.name, CASE WHEN pe.family_name IS NOT NULL THEN pe.given_name END AS given_name,
           pe.family_name, NULL AS email, pe.orcid, NULL AS affiliation, NULL AS affiliation_ror,
           pe.user_id, pe.id AS person_id
         FROM preprint_authors pa JOIN people pe ON pe.id = pa.person_id
         WHERE pa.preprint_id = ? ORDER BY pa.position`,
      )
      .bind(preprintId)
      .all<PreviousAuthor>())
  }
  authors.forEach((a, i) => {
    const isMe = a.user_id === user.id
    // The submitter's own entry fills what it lacks from their account.
    const affiliation = a.affiliation ?? (isMe ? user.affiliation : null)
    // And its name parts, when the earlier version had none, from the account's (#178).
    const parts =
      !a.family_name && isMe && user.familyName
        ? { given: user.givenName, family: user.familyName }
        : { given: a.given_name, family: a.family_name }
    stmts.push(
      db
        .prepare(
          `INSERT INTO submission_authors (id, submission_id, position, name, given_name,
             family_name, email, orcid, affiliation, affiliation_ror, user_id, person_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          crypto.randomUUID(),
          id,
          i,
          a.name,
          parts.given,
          parts.family,
          a.email ?? (isMe ? user.email : null),
          a.orcid ?? (isMe ? user.orcid : null),
          affiliation,
          a.affiliation ? a.affiliation_ror : null,
          a.user_id,
          a.person_id,
        ),
    )
  })
  await db.batch(stmts)
  return { from: prev?.submission_id ?? null }
}

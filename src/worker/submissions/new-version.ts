/**
 * A new version's draft starts as a copy of the version before it: that version's submission, its
 * metadata as accepted (license, statements, keywords, language, subjects) and its authors as they
 * were entered (affiliations, ROR ids, emails, ORCID iDs, and the accounts and catalog people they
 * are). The title and abstract are the latest version's on the preprint row (the import keeps an
 * OSF version's abstract there, not on its record), and the journal article is the work's.
 *
 * A version imported from OSF without a record of its own has only the preprint row to copy:
 * its authors' names and ORCID iDs, with the submitter's own affiliation and email from their
 * account.
 */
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

/** What a version's submission and the preprint row both carry, copied as is. */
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

/** The submission the preprint's latest version came from, when it has one. */
export async function previousSubmission(
  db: D1Database,
  preprintId: string,
): Promise<string | null> {
  const row = await db
    .prepare(
      `SELECT s.id FROM preprints p
       JOIN preprint_versions pv ON pv.preprint_id = p.id AND pv.version = p.current_version
       JOIN submissions s ON s.id = pv.submission_id AND s.state = 'accepted'
       WHERE p.id = ?`,
    )
    .bind(preprintId)
    .first<{ id: string }>()
  return row?.id ?? null
}

/**
 * Write the draft `id` for a new version of `preprintId`, started by `user`, the preprint's
 * submitter. The caller checks they may.
 */
export async function startNewVersion(
  db: D1Database,
  preprintId: string,
  user: Pick<UserRow, 'id' | 'email' | 'orcid' | 'affiliation'>,
  id: string,
): Promise<{ from: string | null }> {
  const from = await previousSubmission(db, preprintId)
  const stmts: D1PreparedStatement[] = []
  let authors: PreviousAuthor[]
  const into = `INSERT INTO submissions (id, preprint_id, submitter_id, title, abstract,
    ${COPIED.join(', ')}, publication_doi)`
  if (from) {
    stmts.push(
      db
        .prepare(
          `${into} SELECT ?, p.id, ?, p.title, coalesce(p.abstract, ''),
             ${COPIED.map((c) => `s.${c}`).join(', ')}, p.publication_doi
           FROM preprints p, submissions s WHERE p.id = ? AND s.id = ?`,
        )
        .bind(id, user.id, preprintId, from),
      db
        .prepare(
          `INSERT INTO submission_subjects (submission_id, subject_id)
           SELECT ?, subject_id FROM submission_subjects WHERE submission_id = ?`,
        )
        .bind(id, from),
    )
    // An author's account: the one on the entry, else the one their catalog person is claimed by
    // (an imported version's authors are people, not accounts).
    ;({ results: authors } = await db
      .prepare(
        `SELECT a.name, a.given_name, a.family_name, a.email, a.orcid, a.affiliation,
           a.affiliation_ror, coalesce(a.user_id, pe.user_id) AS user_id, a.person_id
         FROM submission_authors a LEFT JOIN people pe ON pe.id = a.person_id
         WHERE a.submission_id = ? ORDER BY a.position`,
      )
      .bind(from)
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
          a.given_name,
          a.family_name,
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
  return { from }
}

/**
 * Accept → the catalog. Turns an accepted submission into a public preprint version.
 *
 * A new paper gets a new preprint (an OSF-style 5-character id) at version 1. A new version of
 * an existing paper updates the preprint in place — current version, its metadata, the version
 * date — and leaves `first_posted_at` alone, so year counts keep the paper where it started.
 * Either way a `preprint_versions` row records the version with its own DOI,
 * and it, `version_authors` and `version_subjects` keep the version's metadata as accepted.
 *
 * All catalog writes go in one D1 batch, which D1 runs as a transaction: a half-published
 * preprint (row but no authors, or no search entry) can't happen. The batch also asks for the
 * version's DOI and the preprint's base DOI, which Doily deposits and Crossref registers after
 * (src/worker/dois/): until then the version has none.
 */
import { indexPreprint } from '../catalog/fts'
import { requestBaseDoi, requestDoi } from '../dois/sync'
import type { WorkerEnv } from '../env'
import { HttpError, now } from '../http'
import { contentKey } from './content-key'

/** OSF guids avoid easily confused characters; ours follow suit so ids look alike. */
const ID_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'

async function newPreprintId(env: WorkerEnv): Promise<string> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const bytes = crypto.getRandomValues(new Uint8Array(5))
    const id = [...bytes].map((b) => ID_ALPHABET[b % ID_ALPHABET.length]).join('')
    const taken = await env.DB.prepare('SELECT 1 FROM preprints WHERE id = ?').bind(id).first()
    if (!taken) return id
  }
  throw new HttpError(500, 'Could not allocate a preprint id')
}

interface SubmissionRow {
  id: string
  preprint_id: string | null
  version: number | null
  submitter_id: string
  title: string
  abstract: string
  license_id: string | null
  has_coi: number | null
  coi_statement: string | null
  data_status: string | null
  data_links: string
  prereg_status: string | null
  prereg_links: string
  materials_status: string | null
  materials_links: string
  supplement_links: string
  tags: string
  language: string
  publication_doi: string | null
  file_hash: string | null
  file_name: string | null
}

interface AuthorRow {
  id: string
  position: number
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

export interface Published {
  preprintId: string
  version: number
  versionId: string
  isNew: boolean
  /** A new version named a journal article the earlier versions' DOIs don't carry yet. */
  journalDoiChanged: boolean
  /** Catalog people made for this accept, for taking it back (moderation/unpublish.ts). */
  newPeople: string[]
  /** What a new version replaced on the preprint, for taking it back; null for a new preprint. */
  before: PreprintSnapshot | null
}

/**
 * The preprint row's latest-version fields, its authors and subjects, and its search entry, as
 * they were before a new version replaced them. Kept in the accept's event so a changed decision
 * can put them back exactly (moderation/unpublish.ts).
 */
export interface PreprintSnapshot {
  row: Record<string, unknown>
  authors: { person_id: string; position: number }[]
  subjects: string[]
  fts: { author: string | null; tag: string | null; subject: string | null } | null
}

/** The preprint columns a new version overwrites (the UPDATE below). */
export const SNAPSHOT_COLUMNS = [
  'title',
  'abstract',
  'current_version',
  'version_posted_at',
  'modified_at',
  'license_id',
  'publication_doi',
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
  'author_count',
  'first_author',
] as const

async function snapshot(
  env: WorkerEnv,
  preprintId: string,
  seq: number,
): Promise<PreprintSnapshot> {
  const [row, authors, subjects, fts] = await env.DB.batch([
    env.DB.prepare(`SELECT ${SNAPSHOT_COLUMNS.join(', ')} FROM preprints WHERE id = ?`).bind(
      preprintId,
    ),
    env.DB.prepare(
      'SELECT person_id, position FROM preprint_authors WHERE preprint_id = ? ORDER BY position',
    ).bind(preprintId),
    env.DB.prepare('SELECT subject_id FROM preprint_subjects WHERE preprint_id = ?').bind(
      preprintId,
    ),
    env.DB.prepare('SELECT author, tag, subject FROM preprints_fts WHERE rowid = ?').bind(seq),
  ])
  return {
    row: (row!.results[0] ?? {}) as Record<string, unknown>,
    authors: authors!.results as { person_id: string; position: number }[],
    subjects: (subjects!.results as { subject_id: string }[]).map((r) => r.subject_id),
    fts: (fts!.results[0] as PreprintSnapshot['fts']) ?? null,
  }
}

/**
 * Find or create the catalog person for each author; returns person ids in author order.
 *
 * Only an author's own catalog person is matched by identity and updated:
 * the one already tied to their account, or the one carrying an ORCID iD their account verified
 * by signing in with ORCID. A typed ORCID that isn't verified never links to, renames or adds
 * itself to someone else's record; it goes on a new person, marked unverified. A person picked
 * from the catalog in the Authors step is linked as chosen (moderators check authorship) but
 * keeps their own name and identifiers.
 *
 * An author listed by the address of an account here, who hasn't opened the submission since,
 * becomes that account's author first (as signing in would, coauthors.ts), when the address is
 * on the submission once and the account is on it nowhere else. The account's person is used, as
 * for one who opened it, but not renamed: the name was typed by the submitter.
 *
 * An account on the submission twice (a submitter who typed their own address for a co-author)
 * is the person of neither entry but its own, so two authors never become one.
 *
 * Only the submitter's own person takes the name on the submission. A co-author's entry, even
 * one tied to their account, carries a name the submitter can still change: taken as given, it
 * renamed the co-author's page, OSF-era preprints and all. Theirs fills in identifiers only.
 */
async function resolvePeople(
  env: WorkerEnv,
  authors: AuthorRow[],
  submitterId: string,
): Promise<{ ids: string[]; inserts: D1PreparedStatement[]; created: string[] }> {
  const ids: string[] = []
  const inserts: D1PreparedStatement[] = []
  const created: string[] = []
  const tally = (keys: (string | null)[]) => {
    const m = new Map<string, number>()
    for (const k of keys) if (k) m.set(k, (m.get(k) ?? 0) + 1)
    return m
  }
  const emails = tally(authors.map((a) => a.email?.trim().toLowerCase() || null))
  const users = tally(authors.map((a) => a.user_id))
  // The accounts of every address listed, in one read.
  const { results: accounts } = await env.DB.prepare(
    'SELECT id, lower(email) AS email FROM users WHERE lower(email) IN (SELECT value FROM json_each(?))',
  )
    .bind(JSON.stringify([...emails.keys()]))
    .all<{ id: string; email: string }>()
  for (const a of authors) {
    const email = a.email?.trim().toLowerCase()
    let byEmail = false
    if (!a.user_id && email && emails.get(email) === 1) {
      const owners = accounts.filter((u) => u.email === email)
      const u = owners.length === 1 ? owners[0]! : null
      if (u && !users.has(u.id)) {
        a.user_id = u.id
        users.set(u.id, 1)
        byEmail = true
        inserts.push(
          env.DB.prepare(
            'UPDATE submission_authors SET user_id = ? WHERE id = ? AND user_id IS NULL',
          ).bind(a.user_id, a.id),
        )
      }
    }
    const verifiedIn =
      !!a.orcid &&
      !!a.user_id &&
      !!(await env.DB.prepare(
        'SELECT 1 FROM users WHERE id = ? AND orcid = ? AND orcid_verified = 1',
      )
        .bind(a.user_id, a.orcid)
        .first())
    const theirs = !!a.user_id && users.get(a.user_id) === 1
    const verified = theirs && verifiedIn
    let id = a.person_id
    let own = false
    if (!id && theirs) {
      const p = await env.DB.prepare('SELECT id FROM people WHERE user_id = ? LIMIT 1')
        .bind(a.user_id)
        .first<{ id: string }>()
      if (p) [id, own] = [p.id, true]
    }
    if (!id && verified) {
      const p = await env.DB.prepare(
        'SELECT id FROM people WHERE orcid = ? AND orcid_verified = 1 LIMIT 1',
      )
        .bind(a.orcid)
        .first<{ id: string }>()
      if (p) [id, own] = [p.id, true]
    }
    if (!id) {
      id = crypto.randomUUID()
      created.push(id)
      // Only an iD the author's own account verified: one typed on an older draft stays
      // off the catalog.
      inserts.push(
        env.DB.prepare(
          `INSERT INTO people (id, name, given_name, family_name, orcid, orcid_verified, user_id)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        ).bind(
          id,
          a.name,
          a.given_name,
          a.family_name,
          verified ? a.orcid : null,
          verified ? 1 : 0,
          theirs ? a.user_id : null,
        ),
      )
    } else if (own && (byEmail || a.user_id !== submitterId)) {
      // A co-author's, or matched by address only: fill in what we didn't have, keep their name.
      inserts.push(
        env.DB.prepare(
          `UPDATE people SET user_id = coalesce(user_id, ?1), orcid = coalesce(orcid, ?2),
             orcid_verified = max(orcid_verified, ?3)
           WHERE id = ?4`,
        ).bind(a.user_id, verified ? a.orcid : null, verified ? 1 : 0, id),
      )
    } else if (own) {
      // Their own record: take the name as they gave it on this submission, and fill in
      // identifiers we didn't have — never replace one we did.
      inserts.push(
        env.DB.prepare(
          `UPDATE people SET name = ?1, -- a row without parts keeps the person's if the name is the same
             given_name = CASE WHEN ?2 IS NOT NULL THEN ?3 WHEN name = ?1 THEN given_name END,
             family_name = CASE WHEN ?2 IS NOT NULL THEN ?2 WHEN name = ?1 THEN family_name END,
             user_id = coalesce(user_id, ?4), orcid = coalesce(orcid, ?5),
             orcid_verified = max(orcid_verified, ?6)
           WHERE id = ?7`,
        ).bind(
          a.name,
          a.family_name,
          a.given_name,
          a.user_id,
          verified ? a.orcid : null,
          verified ? 1 : 0,
          id,
        ),
      )
    }
    inserts.push(
      env.DB.prepare('UPDATE submission_authors SET person_id = ? WHERE id = ?').bind(id, a.id),
    )
    ids.push(id)
    if (!verified) a.orcid = null
  }
  return { ids, inserts, created }
}

export const CONTENT_CHANGED =
  'The author changed this submission after you opened it. Reload the page to review it as it is now.'

/** `reviewed` is the content key the moderator decided on; other content is not published. */
export async function publishSubmission(
  env: WorkerEnv,
  submissionId: string,
  reviewed?: string,
): Promise<Published> {
  const sub = await env.DB.prepare('SELECT * FROM submissions WHERE id = ?')
    .bind(submissionId)
    .first<SubmissionRow>()
  if (!sub) throw new HttpError(404, 'No such submission')
  if (!sub.file_hash) throw new HttpError(422, 'The submission has no manuscript file')

  const { results: authors } = await env.DB.prepare(
    'SELECT * FROM submission_authors WHERE submission_id = ? ORDER BY position',
  )
    .bind(submissionId)
    .all<AuthorRow>()
  if (!authors.length) throw new HttpError(422, 'The submission has no authors')

  const { results: subjects } = await env.DB.prepare(
    `SELECT s.id, s.name FROM submission_subjects ss JOIN subjects s ON s.id = ss.subject_id
     WHERE ss.submission_id = ?`,
  )
    .bind(submissionId)
    .all<{ id: string; name: string }>()

  if (reviewed !== undefined) {
    const key = await contentKey(
      sub,
      authors,
      subjects.map((s) => s.id),
    )
    if (key !== reviewed) throw new HttpError(409, CONTENT_CHANGED)
  }

  const stamp = now()
  let preprintId: string
  let seq: number
  let version: number
  const isNew = !sub.preprint_id
  let journalDoiChanged = false
  let fromOsf = false

  if (sub.preprint_id) {
    const p = await env.DB.prepare(
      'SELECT seq, state, current_version, publication_doi, source FROM preprints WHERE id = ?',
    )
      .bind(sub.preprint_id)
      .first<{
        seq: number
        state: string
        current_version: number
        publication_doi: string | null
        source: string
      }>()
    if (!p) throw new HttpError(409, 'The preprint this version belongs to no longer exists')
    if (p.state !== 'published') {
      throw new HttpError(409, 'The preprint has been withdrawn; it cannot take a new version')
    }
    preprintId = sub.preprint_id
    seq = p.seq
    fromOsf = p.source === 'osf'
    journalDoiChanged = !!sub.publication_doi && sub.publication_doi !== p.publication_doi
    // Contiguous numbering: the version fixed at submit, unless something else has been
    // accepted since, in which case this one follows it.
    version = Math.max(sub.version ?? p.current_version + 1, p.current_version + 1)
  } else {
    preprintId = await newPreprintId(env)
    const max = await env.DB.prepare('SELECT coalesce(max(seq), 0) AS m FROM preprints').first<{
      m: number
    }>()
    seq = (max?.m ?? 0) + 1
    version = 1
  }

  const versionId = crypto.randomUUID()
  const before = isNew ? null : await snapshot(env, preprintId, seq)
  const {
    ids: personIds,
    inserts: personStmts,
    created: newPeople,
  } = await resolvePeople(env, authors, sub.submitter_id)
  const stmts: D1PreparedStatement[] = [...personStmts]
  if (!isNew) {
    // The version this one follows keeps its own abstract: an imported version that was current
    // may have had it only on the preprint row, which is about to be replaced.
    stmts.push(
      env.DB.prepare(
        `UPDATE preprint_versions SET abstract = (SELECT abstract FROM preprints WHERE id = ?1)
         WHERE preprint_id = ?1 AND abstract IS NULL
           AND version = (SELECT current_version FROM preprints WHERE id = ?1)`,
      ).bind(preprintId),
    )
  }

  if (isNew) {
    stmts.push(
      env.DB.prepare(
        `INSERT INTO preprints (id, seq, title, abstract, state, current_version, first_posted_at,
           version_posted_at, modified_at, license_id, publication_doi, has_coi, coi_statement,
           data_status, data_links, prereg_status, prereg_links, materials_status, materials_links,
           tags, language, author_count, first_author, source, submitter_id)
         VALUES (?, ?, ?, ?, 'published', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'native', ?)`,
      ).bind(
        preprintId,
        seq,
        sub.title,
        sub.abstract,
        version,
        stamp,
        stamp,
        stamp,
        sub.license_id,
        sub.publication_doi,
        sub.has_coi,
        sub.coi_statement,
        sub.data_status,
        sub.data_links,
        sub.prereg_status,
        sub.prereg_links,
        sub.materials_status,
        sub.materials_links,
        sub.tags,
        sub.language,
        authors.length,
        authors[0]!.name,
        sub.submitter_id,
      ),
    )
  } else {
    stmts.push(
      env.DB.prepare(
        `UPDATE preprints SET title = ?, abstract = ?, current_version = ?, version_posted_at = ?,
           modified_at = ?, license_id = ?, publication_doi = coalesce(?, publication_doi),
           has_coi = ?, coi_statement = ?, data_status = ?, data_links = ?, prereg_status = ?,
           prereg_links = ?, materials_status = ?, materials_links = ?, tags = ?, language = ?,
           author_count = ?, first_author = ?, updated_at = ?
         WHERE id = ?`,
      ).bind(
        sub.title,
        sub.abstract,
        version,
        stamp,
        stamp,
        sub.license_id,
        sub.publication_doi,
        sub.has_coi,
        sub.coi_statement,
        sub.data_status,
        sub.data_links,
        sub.prereg_status,
        sub.prereg_links,
        sub.materials_status,
        sub.materials_links,
        sub.tags,
        sub.language,
        authors.length,
        authors[0]!.name,
        stamp,
        preprintId,
      ),
    )
  }

  stmts.push(
    // The version's own metadata, as accepted, never to change (schema `preprint_versions`).
    env.DB.prepare(
      `INSERT INTO preprint_versions (id, preprint_id, version, title, abstract, doi, posted_at,
         state, file_hash, file_name, submission_id, license_id, has_coi, coi_statement,
         data_status, data_links, prereg_status, prereg_links, materials_status, materials_links,
         supplement_links, tags, language)
       VALUES (?, ?, ?, ?, ?, NULL, ?, 'published', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      versionId,
      preprintId,
      version,
      sub.title,
      sub.abstract,
      stamp,
      sub.file_hash,
      sub.file_name,
      submissionId,
      sub.license_id,
      sub.has_coi,
      sub.coi_statement,
      sub.data_status,
      sub.data_links,
      sub.prereg_status,
      sub.prereg_links,
      sub.materials_status,
      sub.materials_links,
      sub.supplement_links ?? '[]',
      sub.tags,
      sub.language,
    ),
    ...authors.map((a, i) =>
      env.DB.prepare(
        `INSERT INTO version_authors (version_id, position, person_id, name, given_name,
           family_name, orcid, affiliation, affiliation_ror)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        versionId,
        i,
        personIds[i],
        a.name,
        a.given_name,
        a.family_name,
        a.orcid,
        a.affiliation,
        a.affiliation ? a.affiliation_ror : null,
      ),
    ),
    ...subjects.map((s) =>
      env.DB.prepare(
        'INSERT OR IGNORE INTO version_subjects (version_id, subject_id) VALUES (?, ?)',
      ).bind(versionId, s.id),
    ),
    requestDoi(env.DB, { versionId, preprintId, version }),
    // The base DOI, new or sent again with this version as its latest (`series`).
    ...requestBaseDoi(env.DB, env, { preprintId, fromOsf }),
    env.DB.prepare('DELETE FROM preprint_authors WHERE preprint_id = ?').bind(preprintId),
    env.DB.prepare('DELETE FROM preprint_subjects WHERE preprint_id = ?').bind(preprintId),
    // One statement per author keeps each well under D1's 100-parameter cap, whatever the
    // author count.
    ...personIds.map((pid, i) =>
      env.DB.prepare(
        'INSERT OR IGNORE INTO preprint_authors (preprint_id, person_id, position) VALUES (?, ?, ?)',
      ).bind(preprintId, pid, i),
    ),
    ...subjects.map((s) =>
      env.DB.prepare(
        'INSERT OR IGNORE INTO preprint_subjects (preprint_id, subject_id) VALUES (?, ?)',
      ).bind(preprintId, s.id),
    ),
    env.DB.prepare('UPDATE submissions SET preprint_id = ?, version = ? WHERE id = ?').bind(
      preprintId,
      version,
      submissionId,
    ),
  )

  stmts.push(...indexPreprint(env.DB, preprintId))
  await env.DB.batch(stmts)
  return { preprintId, version, versionId, isNew, journalDoiChanged, newPeople, before }
}

/**
 * Taking an accept back, when a moderator changes the decision (shared/decision-change.ts).
 * Allowed only while nothing has gone to Crossref, so this undoes what `publishSubmission` did
 * and nothing more had happened since:
 *
 *  - Version 1: the preprint leaves the catalog as if it had never been public: its row, the
 *    version, their authors and subjects, its search entry, its DOI rows (none sent), the
 *    page counts of its few minutes, and the catalog people made for it alone.
 *  - A later version: the version goes, and the preprint row, its authors and subjects and its
 *    search entry go back to what they were before (the snapshot the accept kept; for an accept
 *    made before snapshots, the version before's own record). The base DOI is sent again with
 *    the earlier version as its latest.
 *
 * One D1 batch, which runs as a transaction.
 */
import type { DoiProgress } from '~/shared/decision-change'

import { HAS_OWN_RECORD } from '../catalog/own-record'
import { baseRowId, CLAIM_MINUTES } from '../dois/sync'
import type { WorkerEnv } from '../env'
import { HttpError, now } from '../http'
import { SNAPSHOT_COLUMNS, type PreprintSnapshot } from './publish'

/** The version an accepted submission made, and where its preprint stands now. */
export interface AcceptedVersion {
  preprintId: string
  versionId: string
  version: number
  seq: number
  preprintState: string
  currentVersion: number
  /** A new version, a draft included, open against the preprint. */
  newerOpen: boolean
  withdrawalOpen: boolean
  doi: DoiProgress
}

/** Nothing of the row has gone to Doily: no DOI, no first create kept, no deposit. */
const UNSENT = 'doi IS NULL AND mint_request IS NULL AND deposit_id IS NULL'

export async function acceptedVersion(
  db: D1Database,
  submissionId: string,
): Promise<AcceptedVersion | null> {
  const v = await db
    .prepare(
      `SELECT pv.id AS versionId, pv.version, p.id AS preprintId, p.seq, p.state AS preprintState,
         p.current_version AS currentVersion,
         EXISTS (SELECT 1 FROM submissions o WHERE o.preprint_id = p.id AND o.id != ?1
           AND o.state IN ('draft', 'pending', 'revisions_requested')) AS newerOpen,
         EXISTS (SELECT 1 FROM withdrawal_requests w WHERE w.preprint_id = p.id
           AND w.state = 'pending') AS withdrawalOpen
       FROM preprint_versions pv JOIN preprints p ON p.id = pv.preprint_id
       WHERE pv.submission_id = ?1 ORDER BY pv.version DESC LIMIT 1`,
    )
    .bind(submissionId)
    .first<
      Omit<AcceptedVersion, 'doi' | 'newerOpen' | 'withdrawalOpen'> & {
        newerOpen: number
        withdrawalOpen: number
      }
    >()
  if (!v) return null
  return {
    ...v,
    newerOpen: !!v.newerOpen,
    withdrawalOpen: !!v.withdrawalOpen,
    doi: await doiProgress(db, v.preprintId, v.versionId, v.version === 1),
  }
}

/**
 * Whether the accept's DOI requests have gone to Doily: the version's row, and for a new
 * preprint its base row too (both asked for at Accept).
 */
export async function doiProgress(
  db: D1Database,
  preprintId: string,
  versionId: string,
  withBase: boolean,
): Promise<DoiProgress> {
  const ids = withBase ? [versionId, baseRowId(preprintId)] : [versionId]
  const { results } = await db
    .prepare(
      `SELECT (${UNSENT}) AS unsent,
         (claimed_at IS NOT NULL AND claimed_at >= datetime('now', ?)) AS claimed
       FROM version_dois WHERE version_id IN (SELECT value FROM json_each(?))`,
    )
    .bind(`-${CLAIM_MINUTES} minutes`, JSON.stringify(ids))
    .all<{ unsent: number; claimed: number }>()
  if (!results.length) return 'none'
  if (results.some((r) => !r.unsent)) return 'sent'
  if (results.some((r) => r.claimed)) return 'sending'
  return 'unsent'
}

/** What the accept's event kept about it (routes/moderation.ts `decide`). */
export interface AcceptData {
  newPeople?: string[]
  before?: PreprintSnapshot | null
}

/**
 * Take the accepted version out of the catalog. The caller has checked the rule; this checks the
 * DOI once more, right before, since a sweep may have sent it in between.
 */
export async function unpublishAccepted(
  env: WorkerEnv,
  submissionId: string,
  data: AcceptData,
): Promise<{ preprintId: string; version: number; removedPreprint: boolean }> {
  const db = env.DB
  const v = await acceptedVersion(db, submissionId)
  if (!v) throw new HttpError(409, 'The preprint for this decision was not found.')
  if (v.doi === 'sent' || v.doi === 'sending') {
    throw new HttpError(
      409,
      'Its DOI has been sent to Crossref, so the acceptance stands. To take the preprint down, withdraw it.',
    )
  }
  const people = JSON.stringify(data.newPeople ?? [])
  const stamp = now()
  const stmts: D1PreparedStatement[] = []
  const removedPreprint = v.version === 1

  if (removedPreprint) {
    const p = v.preprintId
    stmts.push(
      db.prepare(`DELETE FROM version_dois WHERE preprint_id = ? AND ${UNSENT}`).bind(p),
      db.prepare('DELETE FROM version_authors WHERE version_id = ?').bind(v.versionId),
      db.prepare('DELETE FROM version_subjects WHERE version_id = ?').bind(v.versionId),
      db.prepare('DELETE FROM preprint_versions WHERE preprint_id = ?').bind(p),
      db.prepare('DELETE FROM preprint_authors WHERE preprint_id = ?').bind(p),
      db.prepare('DELETE FROM preprint_subjects WHERE preprint_id = ?').bind(p),
      db.prepare('DELETE FROM preprint_permissions WHERE preprint_id = ?').bind(p),
      db.prepare('DELETE FROM usage_events WHERE preprint_id = ?').bind(p),
      db.prepare('DELETE FROM usage_daily WHERE preprint_id = ?').bind(p),
      db.prepare('DELETE FROM preprints_fts WHERE rowid = ?').bind(v.seq),
      db.prepare('DELETE FROM preprints WHERE id = ?').bind(p),
      db
        .prepare('UPDATE submissions SET preprint_id = NULL, version = 1 WHERE id = ?')
        .bind(submissionId),
    )
  } else {
    const before = data.before ?? (await fromPreviousVersion(db, v.preprintId, v.version - 1))
    if (!before) {
      throw new HttpError(
        409,
        'The version before this one has no record of its own to go back to. Withdraw this version instead.',
      )
    }
    const cols = SNAPSHOT_COLUMNS.filter((c) => c in before.row)
    const row = before.row
    stmts.push(
      db.prepare(`DELETE FROM version_dois WHERE version_id = ? AND ${UNSENT}`).bind(v.versionId),
      // The base, sent again with the earlier version as its latest.
      db
        .prepare(
          'UPDATE version_dois SET stale = 1, changed_at = ?, updated_at = ? WHERE version_id = ?',
        )
        .bind(new Date().toISOString(), stamp, baseRowId(v.preprintId)),
      db.prepare('DELETE FROM version_authors WHERE version_id = ?').bind(v.versionId),
      db.prepare('DELETE FROM version_subjects WHERE version_id = ?').bind(v.versionId),
      db.prepare('DELETE FROM preprint_versions WHERE id = ?').bind(v.versionId),
      db
        .prepare(
          `UPDATE preprints SET ${cols.map((c) => `${c} = ?`).join(', ')}, updated_at = ?
           WHERE id = ?`,
        )
        .bind(...cols.map((c) => row[c] ?? null), stamp, v.preprintId),
      db.prepare('DELETE FROM preprint_authors WHERE preprint_id = ?').bind(v.preprintId),
      db.prepare('DELETE FROM preprint_subjects WHERE preprint_id = ?').bind(v.preprintId),
      ...before.authors.map((a) =>
        db
          .prepare(
            'INSERT OR IGNORE INTO preprint_authors (preprint_id, person_id, position) VALUES (?, ?, ?)',
          )
          .bind(v.preprintId, a.person_id, a.position),
      ),
      ...before.subjects.map((s) =>
        db
          .prepare(
            'INSERT OR IGNORE INTO preprint_subjects (preprint_id, subject_id) VALUES (?, ?)',
          )
          .bind(v.preprintId, s),
      ),
      db.prepare('DELETE FROM preprints_fts WHERE rowid = ?').bind(v.seq),
      db
        .prepare(
          'INSERT INTO preprints_fts (rowid, title, abstract, author, tag, subject) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .bind(
          v.seq,
          row['title'] ?? '',
          row['abstract'] ?? '',
          before.fts?.author ?? '',
          before.fts?.tag ?? '',
          before.fts?.subject ?? '',
        ),
      db.prepare('UPDATE submissions SET version = ? WHERE id = ?').bind(v.version, submissionId),
    )
  }
  // People made for this accept alone, now on nothing.
  stmts.push(
    db
      .prepare(
        `DELETE FROM people WHERE id IN (SELECT value FROM json_each(?))
           AND NOT EXISTS (SELECT 1 FROM version_authors va WHERE va.person_id = people.id)
           AND NOT EXISTS (SELECT 1 FROM preprint_authors pa WHERE pa.person_id = people.id)
           AND NOT EXISTS (SELECT 1 FROM preprint_permissions pp WHERE pp.person_id = people.id)`,
      )
      .bind(people),
    db
      .prepare(
        `UPDATE submission_authors SET person_id = NULL WHERE submission_id = ?
           AND person_id IS NOT NULL AND person_id NOT IN (SELECT id FROM people)`,
      )
      .bind(submissionId),
  )
  await db.batch(stmts)
  return { preprintId: v.preprintId, version: v.version, removedPreprint }
}

/**
 * For an accept made before accepts kept a snapshot: the version before's own record, which is
 * what the preprint row copied when it was the latest. The journal article is the work's, so it
 * stays as it is. Null when that version has no record of its own.
 */
async function fromPreviousVersion(
  db: D1Database,
  preprintId: string,
  version: number,
): Promise<PreprintSnapshot | null> {
  const pv = await db
    .prepare(
      `SELECT pv.* FROM preprint_versions pv
       WHERE pv.preprint_id = ? AND pv.version = ? AND ${HAS_OWN_RECORD()}`,
    )
    .bind(preprintId, version)
    .first<Record<string, unknown>>()
  if (!pv) return null
  const [authors, subjects] = await db.batch([
    db
      .prepare(
        'SELECT person_id, position, name FROM version_authors WHERE version_id = ? ORDER BY position',
      )
      .bind(pv['id']),
    db
      .prepare(
        `SELECT s.id, s.name FROM version_subjects vs JOIN subjects s ON s.id = vs.subject_id
         WHERE vs.version_id = ?`,
      )
      .bind(pv['id']),
  ])
  const a = authors!.results as { person_id: string; position: number; name: string }[]
  const s = subjects!.results as { id: string; name: string }[]
  let tags: string[] = []
  try {
    tags = JSON.parse(String(pv['tags'] ?? '[]')) as string[]
  } catch {
    tags = []
  }
  const copied = [
    'title',
    'abstract',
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
  return {
    row: {
      ...Object.fromEntries(copied.map((c) => [c, pv[c] ?? null])),
      current_version: version,
      version_posted_at: pv['posted_at'],
      modified_at: now(),
      author_count: a.length,
      first_author: a[0]?.name ?? null,
    },
    authors: a.map(({ person_id, position }) => ({ person_id, position })),
    subjects: s.map((x) => x.id),
    fts: {
      author: a.map((x) => x.name).join('; '),
      tag: tags.join('; '),
      subject: s.map((x) => x.name).join('; '),
    },
  }
}

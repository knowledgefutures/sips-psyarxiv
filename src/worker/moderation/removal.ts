/**
 * Removed preprints (beta feedback #82): a legal or ethical takedown, unlike a withdrawal. The
 * page becomes a tombstone (dates, DOIs, the public reason), the preprint leaves every list, and
 * its files are for admins only. Later an admin purges removed content: the files are deleted from
 * R2 and the title, abstract, authors and links cleared (the DOI rows' copy of the first deposit
 * too), keeping the id, DOIs, dates, the reason and the event history, so the DOI still resolves
 * to the tombstone.
 *
 * At removal each registered DOI is owed one more record, marked removed, with only what the
 * tombstone shows (dois/input.ts). It needs nothing a purge clears: a purge sends nothing itself,
 * and a record still owed (Doily was down) goes after it.
 */
import { markDoisStale } from '../dois/sync'
import type { WorkerEnv } from '../env'
import { FILE_PREFIX } from '../files'
import { HttpError, now } from '../http'
import { files } from '../storage'

const REMOVABLE = ['published', 'withdrawn']

/** Take a preprint down. Returns the state it was in. */
export async function removePreprint(
  env: WorkerEnv,
  preprintId: string,
  publicReason: string,
  actorId: string,
): Promise<string> {
  const row = await env.DB.prepare('SELECT state FROM preprints WHERE id = ?')
    .bind(preprintId)
    .first<{ state: string }>()
  if (!row) throw new HttpError(404, 'No such preprint')
  if (!REMOVABLE.includes(row.state)) throw new HttpError(409, 'This preprint is already removed')
  const stamp = now()
  const res = await env.DB.batch([
    env.DB.prepare(
      `UPDATE preprints SET state = 'removed', removed_at = ?, removal_reason = ?, modified_at = ?,
         updated_at = ? WHERE id = ? AND state = ?`,
    ).bind(stamp, publicReason, stamp, stamp, preprintId, row.state),
    env.DB.prepare(
      `UPDATE preprint_versions SET state = 'removed', updated_at = ? WHERE preprint_id = ?`,
    ).bind(stamp, preprintId),
    // A pending author request is moot once the preprint is gone.
    env.DB.prepare(
      `UPDATE withdrawal_requests SET state = 'approved', decided_by = ?, decided_at = ?,
         updated_at = ? WHERE preprint_id = ? AND state = 'pending'`,
    ).bind(actorId, stamp, stamp, preprintId),
  ])
  if (!res[0]!.meta.changes) throw new HttpError(409, 'This preprint changed; reload and try again')
  await markDoisStale(env.DB, preprintId)
  return row.state
}

export interface PurgeResult {
  preprints: string[]
  files: number
}

/**
 * Purge removed preprints not yet purged: all of them, those removed at least `olderThanDays`
 * ago, or one by id (#82, Travis 2026-11-24).
 */
export async function purgeRemoved(
  env: WorkerEnv,
  which: { olderThanDays: number | null } | { id: string },
): Promise<PurgeResult> {
  const { results } =
    'id' in which
      ? await env.DB.prepare(
          `SELECT id, seq FROM preprints WHERE id = ? AND state = 'removed' AND purged_at IS NULL`,
        )
          .bind(which.id)
          .all<{ id: string; seq: number }>()
      : await env.DB.prepare(
          `SELECT id, seq FROM preprints WHERE state = 'removed' AND purged_at IS NULL
             AND (? IS NULL OR removed_at <= datetime('now', '-' || ? || ' days'))
           ORDER BY removed_at LIMIT 200`,
        )
          .bind(which.olderThanDays, which.olderThanDays)
          .all<{ id: string; seq: number }>()
  let files = 0
  for (const p of results) files += await purgeOne(env, p)
  return { preprints: results.map((r) => r.id), files }
}

/**
 * Delete one removed preprint's files and clear its content. A native file is deleted only when
 * no preprint that is still up uses the same bytes. Returns how many files were deleted.
 */
async function purgeOne(env: WorkerEnv, p: { id: string; seq: number }): Promise<number> {
  const [native, copies] = await env.DB.batch([
    env.DB.prepare(
      `SELECT DISTINCT v.file_hash AS hash FROM preprint_versions v
       WHERE v.preprint_id = ? AND v.file_hash IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM preprint_versions o JOIN preprints op ON op.id = o.preprint_id
           WHERE o.file_hash = v.file_hash AND op.id != v.preprint_id AND op.state != 'removed')`,
    ).bind(p.id),
    env.DB.prepare(
      `SELECT id, r2_key AS key FROM osf_files WHERE preprint_id = ? AND r2_key IS NOT NULL`,
    ).bind(p.id),
  ])
  const keys = [
    ...(native!.results as { hash: string }[]).map((r) => `${FILE_PREFIX}${r.hash}`),
    ...(copies!.results as { key: string }[]).map((r) => r.key),
  ]
  if (keys.length) await files(env).delete(keys)
  const stamp = now()
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE preprints SET title = 'Removed preprint', abstract = NULL, tags = '[]',
         data_links = '[]', prereg_links = '[]', materials_links = '[]', coi_statement = NULL,
         first_author = NULL, author_count = 0, osf_url = NULL, osf_download_url = NULL,
         osf_node_id = NULL, purged_at = ?, updated_at = ? WHERE id = ?`,
    ).bind(stamp, stamp, p.id),
    env.DB.prepare(
      `UPDATE preprint_versions SET title = 'Removed preprint', abstract = NULL, file_name = NULL,
         file_history = NULL, osf_download_url = NULL, tags = '[]', data_links = '[]',
         prereg_links = '[]', materials_links = '[]', supplement_links = '[]', coi_statement = NULL,
         updated_at = ?
       WHERE preprint_id = ?`,
    ).bind(stamp, p.id),
    env.DB.prepare(
      `DELETE FROM version_authors
       WHERE version_id IN (SELECT id FROM preprint_versions WHERE preprint_id = ?)`,
    ).bind(p.id),
    env.DB.prepare(
      `DELETE FROM version_subjects
       WHERE version_id IN (SELECT id FROM preprint_versions WHERE preprint_id = ?)`,
    ).bind(p.id),
    env.DB.prepare('DELETE FROM preprint_authors WHERE preprint_id = ?').bind(p.id),
    // The DOI rows stay, without their copy of the first deposit and Doily's messages about it.
    env.DB.prepare(
      'UPDATE version_dois SET mint_request = NULL, error = NULL, updated_at = ? WHERE preprint_id = ?',
    ).bind(stamp, p.id),
    env.DB.prepare('DELETE FROM preprint_subjects WHERE preprint_id = ?').bind(p.id),
    env.DB.prepare('DELETE FROM preprints_fts WHERE rowid = ?').bind(p.seq),
    // `gone` keeps the mirror from copying them again (its seed inserts OR IGNORE).
    env.DB.prepare(
      `UPDATE osf_files SET status = 'gone', r2_key = NULL, error = 'purged',
         updated_at = datetime('now') WHERE preprint_id = ?`,
    ).bind(p.id),
  ])
  return keys.length
}

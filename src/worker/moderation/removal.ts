/**
 * Purging a withdrawn preprint whose files were removed (moderation/withdrawal.ts): the files are deleted from R2 and the title, abstract, authors and links
 * cleared (the DOI rows' copy of the first deposit too), keeping the id, DOIs, dates, the public
 * statement and the event history, so the DOI still resolves to the withdrawn page. A purge sends
 * nothing to Crossref itself; the records it leaves name no authors.
 */
import { DUMP_PREFIX } from '../catalog/dumps'
import type { WorkerEnv } from '../env'
import { FILE_PREFIX } from '../files'
import { now } from '../http'
import { imageKeyPrefix } from '../og/card'
import { files } from '../storage'

/** The title a purged preprint is left with; it reads as withdrawn without a prefix. */
export const PURGED_TITLE = 'Withdrawn preprint'

/** Withdrawn with its files removed here, and not yet purged: what bulk purging takes. */
export const PURGEABLE = `state = 'withdrawn' AND removed_at IS NOT NULL AND purged_at IS NULL
  AND removal_category != 'osf'`

/** A preprint to purge: its search-index row, and the year whose bulk file holds its record. */
interface Purgeable {
  id: string
  seq: number
  year: string | null
}

export interface PurgeResult {
  preprints: string[]
  files: number
}

/**
 * Purge withdrawn preprints whose files were removed here, not yet purged: all of them, those
 * removed at least `olderThanDays` ago, or one by id. Withdrawals OSF
 * made (`removal_category` `osf`) are purged only one at a time: their metadata stays unless an
 * admin chooses otherwise.
 */
export async function purgeRemoved(
  env: WorkerEnv,
  which: { olderThanDays: number | null } | { id: string },
): Promise<PurgeResult> {
  const { results } =
    'id' in which
      ? await env.DB.prepare(
          `SELECT id, seq, substr(first_posted_at, 1, 4) AS year FROM preprints
           WHERE id = ? AND state = 'withdrawn' AND removed_at IS NOT NULL AND purged_at IS NULL`,
        )
          .bind(which.id)
          .all<Purgeable>()
      : await env.DB.prepare(
          `SELECT id, seq, substr(first_posted_at, 1, 4) AS year FROM preprints WHERE ${PURGEABLE}
             AND (? IS NULL OR removed_at <= datetime('now', '-' || ? || ' days'))
           ORDER BY removed_at LIMIT 200`,
        )
          .bind(which.olderThanDays, which.olderThanDays)
          .all<Purgeable>()
  let files = 0
  for (const p of results) files += await purgeOne(env, p)
  return { preprints: results.map((r) => r.id), files }
}

/**
 * Delete one preprint's files and clear its content. A native file is deleted only when no
 * preprint whose files are kept, and no submission for another preprint, uses the same bytes.
 * Returns how many files were deleted.
 */
async function purgeOne(env: WorkerEnv, p: Purgeable): Promise<number> {
  const [native, copies] = await env.DB.batch([
    env.DB.prepare(
      `SELECT DISTINCT v.file_hash AS hash FROM preprint_versions v
       WHERE v.preprint_id = ? AND v.file_hash IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM preprint_versions o JOIN preprints op ON op.id = o.preprint_id
           WHERE o.file_hash = v.file_hash AND op.id != v.preprint_id AND op.removed_at IS NULL)
         AND NOT EXISTS (SELECT 1 FROM submissions s
           WHERE s.file_hash = v.file_hash AND s.preprint_id IS NOT v.preprint_id)`,
    ).bind(p.id),
    env.DB.prepare(
      `SELECT id, r2_key AS key FROM osf_files WHERE preprint_id = ? AND r2_key IS NOT NULL`,
    ).bind(p.id),
  ])
  const hashes = (native!.results as { hash: string }[]).map((r) => r.hash)
  const keys = [
    ...hashes.map((hash) => `${FILE_PREFIX}${hash}`),
    ...(copies!.results as { key: string }[]).map((r) => r.key),
  ]
  // Its share images (routes/og.ts) show the title: they go too. The route stops serving them as
  // soon as the record is purged; this removes the stored copies.
  const drawn = await files(env).list({ prefix: imageKeyPrefix(p.id) })
  keys.push(...drawn.objects.map((o) => o.key))
  const manuscripts = keys.length - drawn.objects.length
  // Its year's bulk file (catalog/dumps.ts) holds the title, abstract and authors as they were
  // when it was built, and anyone can download it: it goes too, and is absent from /api/v1/dumps
  // until an admin rebuilds it (Staff → Bulk data).
  if (p.year && /^\d{4}$/.test(p.year)) keys.push(`${DUMP_PREFIX}psyarxiv-${p.year}.jsonl.gz`)
  if (keys.length) await files(env).delete(keys)
  const stamp = now()
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE preprints SET title = ?, abstract = NULL, tags = '[]',
         data_links = '[]', prereg_links = '[]', materials_links = '[]', coi_statement = NULL,
         first_author = NULL, author_count = 0, osf_url = NULL, osf_download_url = NULL,
         osf_node_id = NULL, purged_at = ?, updated_at = ? WHERE id = ?`,
    ).bind(PURGED_TITLE, stamp, stamp, p.id),
    env.DB.prepare(
      `UPDATE preprint_versions SET title = ?, abstract = NULL, file_name = NULL,
         file_history = NULL, osf_download_url = NULL, tags = '[]', data_links = '[]',
         prereg_links = '[]', materials_links = '[]', supplement_links = '[]', coi_statement = NULL,
         updated_at = ?
       WHERE preprint_id = ?`,
    ).bind(PURGED_TITLE, stamp, p.id),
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
    // The record of the deleted bytes goes with them: `putFile` skips the store for a hash it
    // has a row for, so the same file uploaded again would be recorded and never stored.
    env.DB.prepare('DELETE FROM files WHERE hash IN (SELECT value FROM json_each(?))').bind(
      JSON.stringify(hashes),
    ),
  ])
  return manuscripts + drawn.objects.length
}

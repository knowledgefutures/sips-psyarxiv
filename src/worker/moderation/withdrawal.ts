/**
 * Withdrawing a posted preprint: the page stays, with a banner and the public statement, and each
 * version's DOI record is sent again marked withdrawn (dois/input.ts). It goes through the sweep
 * like any change, so a Doily outage only delays it.
 *
 * Removals are withdrawals whose files were removed (Kailey and Katie, 2026-12-01, after
 * openRxiv's model): the same status and banner, the page without its download or reader, the
 * files readable by admins until an admin purges them (removal.ts). The files can be removed with
 * the withdrawal or later, with a category for staff (schema `REMOVAL_CATEGORIES`).
 *
 * An admin can restore a withdrawal made here, until it is purged: the preprint is up again, with
 * its files.
 */
import { REMOVAL_CATEGORIES, type RemovalCategory } from '~/db/schema'

import { markDoisStale } from '../dois/sync'
import { HttpError, now } from '../http'

/** The categories an admin picks from; `osf` is the import's own. */
export type RemovalReason = Exclude<RemovalCategory, 'osf'>
export const REMOVAL_REASONS = REMOVAL_CATEGORIES.filter(
  (k): k is RemovalReason => k !== 'osf',
) as [RemovalReason, ...RemovalReason[]]

/** Withdraw a published preprint and its versions; their DOIs are owed an update. */
export async function withdrawPreprint(
  db: D1Database,
  preprintId: string,
  publicReason: string,
  removeFiles: RemovalReason | null = null,
): Promise<void> {
  const stamp = now()
  const res = await db.batch([
    db
      .prepare(
        `UPDATE preprints SET state = 'withdrawn', withdrawn_at = ?, withdrawal_reason = ?,
           removed_at = ?, removal_category = ?, modified_at = ?, updated_at = ?
         WHERE id = ? AND state = 'published'`,
      )
      .bind(stamp, publicReason, removeFiles ? stamp : null, removeFiles, stamp, stamp, preprintId),
    db
      .prepare(
        `UPDATE preprint_versions SET state = 'withdrawn', withdrawn_at = ?, updated_at = ?
         WHERE preprint_id = ? AND state = 'published'`,
      )
      .bind(stamp, stamp, preprintId),
  ])
  if (!res[0]!.meta.changes) throw new HttpError(409, 'This preprint is not published')
  await markDoisStale(db, preprintId)
}

/** Remove the files of a preprint already withdrawn with its files kept. */
export async function removeFiles(
  db: D1Database,
  preprintId: string,
  category: RemovalReason,
): Promise<void> {
  const stamp = now()
  const res = await db
    .prepare(
      `UPDATE preprints SET removed_at = ?, removal_category = ?, modified_at = ?, updated_at = ?
       WHERE id = ? AND state = 'withdrawn' AND removed_at IS NULL`,
    )
    .bind(stamp, category, stamp, stamp, preprintId)
    .run()
  if (!res.meta.changes) {
    throw new HttpError(
      409,
      'Only a withdrawn preprint that still has its files can have them removed',
    )
  }
}

/**
 * Whether a withdrawn preprint can be restored: withdrawn here (an event of this site's own, not
 * OSF's: OSF took its files down, and this site holds none of them) and not purged.
 */
export async function restorable(db: D1Database, preprintId: string): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT 1 AS ok FROM preprints p WHERE p.id = ?1 AND p.state = 'withdrawn'
         AND p.purged_at IS NULL AND EXISTS (SELECT 1 FROM events e
           WHERE e.entity_type = 'preprint' AND e.entity_id = ?1
             AND e.kind IN ('withdrawn', 'removed') AND json_extract(e.data, '$.source') IS NULL)`,
    )
    .bind(preprintId)
    .first<{ ok: number }>()
  return !!row
}

/**
 * Undo a withdrawal: the preprint and the versions withdrawn with it are up again, with their
 * files if they were removed, and their DOI records are sent again without the withdrawn status.
 * Versions withdrawn before it (on OSF, one at a time) stay withdrawn. Returns whether its files
 * had been removed.
 */
export async function restorePreprint(db: D1Database, preprintId: string): Promise<boolean> {
  if (!(await restorable(db, preprintId))) {
    throw new HttpError(
      409,
      'Only a preprint withdrawn on this site, and not purged, can be restored.',
    )
  }
  const p = await db
    .prepare(
      'SELECT withdrawn_at AS withdrawnAt, removed_at AS removedAt FROM preprints WHERE id = ?',
    )
    .bind(preprintId)
    .first<{ withdrawnAt: string | null; removedAt: string | null }>()
  const stamp = now()
  const res = await db.batch([
    db
      .prepare(
        `UPDATE preprint_versions SET state = 'published', withdrawn_at = NULL,
           withdrawal_reason = NULL, updated_at = ?
         WHERE preprint_id = ? AND state = 'withdrawn'
           AND (? IS NULL OR withdrawn_at IS NULL OR withdrawn_at >= ?)`,
      )
      .bind(stamp, preprintId, p?.withdrawnAt ?? null, p?.withdrawnAt ?? null),
    db
      .prepare(
        `UPDATE preprints SET state = 'published', withdrawn_at = NULL, withdrawal_reason = NULL,
           removed_at = NULL, removal_category = NULL, removal_reason = NULL, modified_at = ?,
           updated_at = ?
         WHERE id = ? AND state = 'withdrawn' AND purged_at IS NULL`,
      )
      .bind(stamp, stamp, preprintId),
  ])
  if (!res[1]!.meta.changes) throw new HttpError(409, 'This preprint changed; reload and try again')
  await markDoisStale(db, preprintId)
  return !!p?.removedAt
}

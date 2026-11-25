/**
 * Withdrawing a posted preprint (beta feedback #82): the page stays, with a banner and the public
 * reason, and each version's DOI record is sent again marked withdrawn (dois/input.ts). It goes
 * through the sweep like any change, so a Doily outage only delays it. There is no way back.
 */
import { markDoisStale } from '../dois/sync'
import { HttpError, now } from '../http'

/** Withdraw a published preprint and its versions; their DOIs are owed an update. */
export async function withdrawPreprint(
  db: D1Database,
  preprintId: string,
  publicReason: string,
): Promise<void> {
  const stamp = now()
  const res = await db.batch([
    db
      .prepare(
        `UPDATE preprints SET state = 'withdrawn', withdrawn_at = ?, withdrawal_reason = ?,
           modified_at = ?, updated_at = ? WHERE id = ? AND state = 'published'`,
      )
      .bind(stamp, publicReason, stamp, stamp, preprintId),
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

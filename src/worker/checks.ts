/**
 * The moderators' checks (`moderation_checks`), kept by admins under Staff, Moderation checks. A failed
 * check's `message` goes into the decision message, where the moderator can edit it.
 */
import type { ModerationCheck } from '~/shared/checks'

export async function listChecks(db: D1Database): Promise<ModerationCheck[]> {
  const { results } = await db
    .prepare(
      `SELECT key, label, message, position, active FROM moderation_checks
       ORDER BY active DESC, position, label`,
    )
    .all<{ key: string; label: string; message: string; position: number; active: number }>()
  return results.map((r) => ({ ...r, active: !!r.active }))
}

/** The keys in a checklist that match no check. Inactive checks still count as known. */
export async function unknownCheckKeys(db: D1Database, keys: string[]): Promise<string[]> {
  if (!keys.length) return []
  const { results } = await db
    .prepare('SELECT key FROM moderation_checks WHERE key IN (SELECT value FROM json_each(?))')
    .bind(JSON.stringify(keys))
    .all<{ key: string }>()
  const known = new Set(results.map((r) => r.key))
  return keys.filter((k) => !known.has(k))
}

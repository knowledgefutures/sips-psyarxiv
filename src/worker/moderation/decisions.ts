/**
 * Decision counts and moderator attribution shared by the decision history (routes/moderation.ts)
 * and the admin overview (routes/admin.ts).
 */
/**
 * The event `actor_id`s that are one account's: the account itself, and the OSF people linked
 * to it (claimed at sign-in through OSF or a verified ORCID, or by an admin), so a moderator's
 * OSF-era decisions count as theirs. Binds the user id three times.
 */
export const ACCOUNT_ACTORS = `SELECT ? AS id
  UNION SELECT id FROM people WHERE user_id = ? AND id LIKE 'osf:%'
  UNION SELECT 'osf:' || osf_guid FROM users WHERE id = ? AND osf_guid IS NOT NULL`

/**
 * The decision history's outcome counts (one grouped scan of the event log, ~170 ms), for the
 * year, source and moderator filters in force, so the tabs agree with the list beneath them.
 * They change only when someone decides something, so each isolate keeps each combination for
 * a minute. A moderator's are an index read of their own events.
 */
const countsCache = new Map<string, { at: number; value: Record<string, number> }>()

export async function decisionCounts(
  db: D1Database,
  all: string[],
  year: number | null,
  source: 'osf' | 'here' | undefined,
  moderator: string | null = null,
): Promise<Record<string, number>> {
  const key = `${year ?? ''}|${source ?? ''}|${moderator ?? ''}`
  const hit = countsCache.get(key)
  if (hit && Date.now() - hit.at < 60_000) return hit.value
  const where = [
    'to_state IN (SELECT value FROM json_each(?))',
    "entity_type IN ('preprint', 'submission')",
    "kind != 'osf_edit_comment'",
    // A decision changed later counts as the one that replaced it (migration 0044).
    'superseded_by IS NULL',
    "NOT (to_state = 'canceled' AND from_state = 'draft')",
  ]
  const binds: unknown[] = [JSON.stringify(all)]
  // Pending on OSF is a count of submissions, so a year means the year they were submitted.
  const pendingWhere = ["source = 'osf'", "state = 'pending'"]
  const pendingBinds: unknown[] = []
  if (source === 'osf') where.push("json_extract(data, '$.source') = 'osf'")
  if (source === 'here') {
    where.push("json_extract(data, '$.source') IS NULL")
    pendingWhere.push('0')
  }
  if (year) {
    where.push('created_at >= ? AND created_at < ?')
    binds.push(`${year}-01-01`, `${year + 1}-01-01`)
    pendingWhere.push('submitted_at >= ? AND submitted_at < ?')
    pendingBinds.push(`${year}-01-01`, `${year + 1}-01-01`)
  }
  // Nobody has decided what is still pending on OSF.
  if (moderator) {
    where.push(`actor_id IN (${ACCOUNT_ACTORS})`)
    binds.push(moderator, moderator, moderator)
    pendingWhere.push('0')
  }
  const [counts, pending] = await db.batch<{ state?: string; n: number }>([
    db
      .prepare(
        // A year reads its range of the created_at index (~250 ms for 2025) instead of the
        // whole log (~680 ms); a moderator reads their own events by actor.
        `SELECT to_state AS state, count(*) AS n
         FROM events ${moderator ? 'INDEXED BY events_actor_idx' : year ? 'INDEXED BY events_created_idx' : ''}
         WHERE ${where.join(' AND ')} GROUP BY to_state`,
      )
      .bind(...binds),
    db
      .prepare(`SELECT count(*) AS n FROM submissions WHERE ${pendingWhere.join(' AND ')}`)
      .bind(...pendingBinds),
  ])
  const byState = Object.fromEntries(counts!.results.map((r) => [r.state, r.n]))
  const value = {
    accepted: byState['accepted'] ?? 0,
    rejected: (byState['rejected'] ?? 0) + (byState['declined'] ?? 0),
    revisions: byState['revisions_requested'] ?? 0,
    withdrawn: byState['withdrawn'] ?? 0,
    canceled: byState['canceled'] ?? 0,
    pending: pending!.results[0]?.n ?? 0,
  }
  countsCache.set(key, { at: Date.now(), value })
  return value
}

/**
 * How a Decisions search reads as an id: a submission's UUID, a version id (`nbdwj_v1`), or a
 * bare five-character preprint id. Anything else is a title or a name. A bare id is also a
 * five-letter word ("sleep"), so the caller searches titles when no record has that id.
 */
export function decisionSearchId(text: string): 'uuid' | 'version' | 'bare' | null {
  const t = text.toLowerCase()
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(t)) return 'uuid'
  if (/^[a-z0-9]{5}_v\d+$/.test(t)) return 'version'
  if (/^[a-z0-9]{5}$/.test(t)) return 'bare'
  return null
}

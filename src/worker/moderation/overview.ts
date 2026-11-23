/**
 * The staff overview: what is waiting now, each moderator's decisions, and moderation over time.
 *
 * Moderation over time joins two sources into one series. Before the move, OSF's history
 * (`osf_records`: per week and per month, computed by tools/osf/build.mjs from OSF's review
 * actions); since, the decisions made here, from `submissions` and the event log. Counts add up.
 * A period's median time to decision weighs the two: OSF's median counts once for each OSF
 * decision that period, beside each decision made here. OSF has no "revisions requested".
 */
import type { MedianInput, TrendRow, TrendUnit } from '~/shared/overview'
import { weightedMedian } from '~/shared/overview'

const DECISIONS = `('accept','request_revisions','reject','decline')`

/** The SQL that turns a timestamp column into its period: the Monday of its week, or its month. */
function periodOf(unit: TrendUnit, col: string): string {
  return unit === 'week' ? `date(${col}, '-6 days', 'weekday 1')` : `strftime('%Y-%m', ${col})`
}

export async function overviewNow(db: D1Database) {
  const [queue, mods] = await db.batch([
    db.prepare(
      `SELECT
         (SELECT count(*) FROM submissions WHERE state = 'pending' AND source = 'native') AS pending,
         (SELECT min(submitted_at) FROM submissions WHERE state = 'pending' AND source = 'native') AS oldestPending,
         (SELECT count(*) FROM submissions WHERE state = 'pending' AND source = 'native' AND preprint_id IS NOT NULL) AS newVersions,
         (SELECT count(*) FROM submissions WHERE state = 'revisions_requested' AND source = 'native') AS withAuthors,
         (SELECT count(*) FROM withdrawal_requests WHERE state = 'pending' AND source = 'native') AS withdrawals,
         (SELECT min(created_at) FROM withdrawal_requests WHERE state = 'pending' AND source = 'native') AS oldestWithdrawal,
         (SELECT count(DISTINCT f.submission_id) FROM submission_flags f JOIN submissions s ON s.id = f.submission_id
            WHERE f.resolved_at IS NULL AND s.state = 'pending' AND s.source = 'native') AS flagged,
         (SELECT count(*) FROM feedback WHERE status = 'new') AS feedback`,
    ),
    // Each moderator's decisions, here and on OSF. OSF's are under the OSF people linked to
    // the account (at sign-in through OSF or a verified ORCID, or by an admin), read by actor.
    db.prepare(
      `WITH mods AS (SELECT id, name FROM users WHERE role IN ('moderator','admin') AND status = 'active'),
       actors AS (
         SELECT id AS uid, id AS actor FROM mods
         UNION SELECT p.user_id, p.id FROM people p
           WHERE p.user_id IN (SELECT id FROM mods) AND p.id LIKE 'osf:%'
         UNION SELECT u.id, 'osf:' || u.osf_guid FROM users u
           WHERE u.id IN (SELECT id FROM mods) AND u.osf_guid IS NOT NULL)
       SELECT m.id, m.name,
         (SELECT count(*) FROM actors a WHERE a.uid = m.id AND a.actor LIKE 'osf:%') > 0 AS osfLinked,
         coalesce(d.last30, 0) AS last30, coalesce(d.allTime, 0) AS allTime, d.lastAt
       FROM mods m LEFT JOIN (
         SELECT a.uid,
           sum(e.created_at >= datetime('now','-30 days')) AS last30,
           count(*) AS allTime,
           max(e.created_at) AS lastAt
         FROM actors a JOIN events e INDEXED BY events_actor_idx ON e.actor_id = a.actor
         WHERE e.kind IN ('accept','request_revisions','reject','decline','osf_accept','osf_reject')
         GROUP BY a.uid
       ) d ON d.uid = m.id
       ORDER BY last30 DESC, allTime DESC, m.name COLLATE NOCASE`,
    ),
  ])
  return {
    queue: queue!.results[0] as {
      pending: number
      oldestPending: string | null
      newVersions: number
      withAuthors: number
      withdrawals: number
      oldestWithdrawal: string | null
      flagged: number
      feedback: number
    },
    moderators: (
      mods!.results as {
        id: string
        name: string
        osfLinked: number
        last30: number
        allTime: number
        lastAt: string | null
      }[]
    ).map((m) => ({ ...m, osfLinked: !!m.osfLinked })),
  }
}

interface OsfPeriod {
  period?: string
  month?: string
  submitted: number
  accepted: number
  rejected: number
  medianHoursToDecision: number | null
  activeModerators: number
}

export async function overviewTrends(db: D1Database, unit: TrendUnit): Promise<TrendRow[]> {
  const key = unit === 'week' ? 'moderation_stats_weekly' : 'moderation_stats'
  const [osf, submitted, decided] = await db.batch([
    db.prepare('SELECT value FROM osf_records WHERE key = ?').bind(key),
    db.prepare(
      `SELECT ${periodOf(unit, 'submitted_at')} AS period, count(*) AS n FROM submissions
       WHERE source = 'native' AND submitted_at IS NOT NULL GROUP BY period`,
    ),
    db.prepare(
      `SELECT ${periodOf(unit, 'e.created_at')} AS period, e.kind, e.actor_id AS actor,
         (julianday(e.created_at) - julianday(s.submitted_at)) * 24 AS hours
       FROM events e JOIN submissions s ON s.id = e.entity_id
       WHERE e.entity_type = 'submission' AND e.kind IN ${DECISIONS} AND s.source = 'native'`,
    ),
  ])

  const rows = new Map<string, TrendRow & { medians: MedianInput[]; actors: Set<string> }>()
  const at = (period: string) => {
    let r = rows.get(period)
    if (!r) {
      r = {
        period,
        submitted: 0,
        accepted: 0,
        revisions: 0,
        rejected: 0,
        medianHours: null,
        moderators: 0,
        medians: [],
        actors: new Set(),
      }
      rows.set(period, r)
    }
    return r
  }

  const raw = (osf!.results[0] as { value: string } | undefined)?.value
  let osfRows: OsfPeriod[] = []
  try {
    osfRows = raw ? (JSON.parse(raw) as OsfPeriod[]) : []
  } catch {
    osfRows = []
  }
  for (const o of osfRows) {
    const period = o.period ?? o.month
    if (!period) continue
    const r = at(period)
    r.submitted += o.submitted
    r.accepted += o.accepted
    r.rejected += o.rejected
    r.moderators += o.activeModerators
    if (o.medianHoursToDecision != null && o.accepted + o.rejected > 0)
      r.medians.push({ value: o.medianHoursToDecision, weight: o.accepted + o.rejected })
  }
  for (const s of submitted!.results as { period: string; n: number }[])
    at(s.period).submitted += s.n
  for (const d of decided!.results as {
    period: string
    kind: string
    actor: string | null
    hours: number | null
  }[]) {
    const r = at(d.period)
    if (d.kind === 'accept') r.accepted++
    else if (d.kind === 'request_revisions') r.revisions++
    else r.rejected++
    if (d.hours != null && d.hours >= 0) r.medians.push({ value: d.hours, weight: 1 })
    if (d.actor) r.actors.add(d.actor)
  }

  return [...rows.values()]
    .sort((a, b) => a.period.localeCompare(b.period))
    .map(({ medians, actors, ...r }) => ({
      ...r,
      moderators: r.moderators + actors.size,
      medianHours: weightedMedian(medians),
    }))
}

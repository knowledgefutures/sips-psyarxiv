/**
 * The staff overview: what is waiting now, each moderator's decisions, and moderation over time.
 *
 * Moderation over time joins two sources into one series. Before the move, OSF's history
 * (`osf_records`: per week and per month, computed by tools/osf/build.mjs from OSF's review
 * actions); since, the decisions made here, from `submissions` and the event log. Counts add up.
 * A period's median time to decision weighs the two: OSF's median counts once for each OSF
 * decision that period, beside each decision made here. OSF has no "revisions requested" or
 * "declined", and no daily figures, so the daily series is this site's alone.
 *
 * Cost (production, 2026-11-23, 171k events): reading the decisions from the event log read
 * every event, 17k rows a load, and the per-moderator totals 19k rows and 0.4 s. The decisions
 * are now read from this site's submissions (an index on `source`) out to their events, and the
 * routes keep both through the edge cache for ten minutes (routes/moderation.ts); only what is
 * waiting is read live.
 */
import type { MedianInput, TrendRow, TrendUnit } from '~/shared/overview'
import { weightedMedian } from '~/shared/overview'

const DECISIONS = `('accept','request_revisions','reject','decline')`

/** The SQL that turns a timestamp column into its period. */
function periodOf(unit: TrendUnit, col: string): string {
  if (unit === 'day') return `date(${col})`
  return unit === 'week' ? `date(${col}, '-6 days', 'weekday 1')` : `strftime('%Y-%m', ${col})`
}

/** What is waiting: cheap counts on indexed columns, read live. */
export async function overviewQueue(db: D1Database) {
  const row = await db
    .prepare(
      `SELECT
         (SELECT count(*) FROM submissions WHERE state = 'pending' AND source = 'native') AS pending,
         (SELECT min(submitted_at) FROM submissions WHERE state = 'pending' AND source = 'native') AS oldestPending,
         (SELECT count(*) FROM submissions WHERE state = 'pending' AND source = 'native' AND preprint_id IS NOT NULL) AS newVersions,
         (SELECT count(*) FROM submissions WHERE state = 'revisions_requested' AND source = 'native') AS withAuthors,
         (SELECT count(*) FROM withdrawal_requests WHERE state = 'pending' AND source = 'native') AS withdrawals,
         (SELECT min(created_at) FROM withdrawal_requests WHERE state = 'pending' AND source = 'native') AS oldestWithdrawal,
         (SELECT count(DISTINCT f.submission_id) FROM submissions s JOIN submission_flags f ON f.submission_id = s.id
            WHERE s.state = 'pending' AND s.source = 'native' AND f.resolved_at IS NULL) AS flagged,
         (SELECT count(*) FROM feedback WHERE status = 'new') AS feedback`,
    )
    .first<{
      pending: number
      oldestPending: string | null
      newVersions: number
      withAuthors: number
      withdrawals: number
      oldestWithdrawal: string | null
      flagged: number
      feedback: number
    }>()
  return row!
}

export interface ModeratorRow {
  id: string
  name: string
  active: boolean
  osfLinked: boolean
  last30: number
  here: number
  osf: number
  lastAt: string | null
}

/**
 * Each moderator's decisions, here and on OSF. OSF's are under the OSF people linked to the
 * account (at sign-in through OSF or a verified ORCID, or by an admin), read by actor. People
 * no longer active are kept, so their history stays visible.
 */
export async function overviewModerators(db: D1Database): Promise<ModeratorRow[]> {
  const { results } = await db
    .prepare(
      `WITH mods AS (SELECT id, name, status FROM users WHERE role IN ('moderator','admin')),
       actors AS (
         SELECT id AS uid, id AS actor FROM mods
         UNION SELECT p.user_id, p.id FROM people p
           WHERE p.user_id IN (SELECT id FROM mods) AND p.id LIKE 'osf:%'
         UNION SELECT u.id, 'osf:' || u.osf_guid FROM users u
           WHERE u.id IN (SELECT id FROM mods) AND u.osf_guid IS NOT NULL)
       SELECT m.id, m.name, m.status = 'active' AS active,
         (SELECT count(*) FROM actors a WHERE a.uid = m.id AND a.actor LIKE 'osf:%') > 0 AS osfLinked,
         coalesce(d.last30, 0) AS last30, coalesce(d.here, 0) AS here, coalesce(d.osf, 0) AS osf,
         d.lastAt
       FROM mods m LEFT JOIN (
         SELECT a.uid,
           sum(e.kind IN ${DECISIONS} AND e.created_at >= datetime('now','-30 days')) AS last30,
           sum(e.kind IN ${DECISIONS}) AS here,
           sum(e.kind IN ('osf_accept','osf_reject')) AS osf,
           max(e.created_at) AS lastAt
         FROM actors a JOIN events e INDEXED BY events_actor_idx ON e.actor_id = a.actor
         WHERE e.kind IN ('accept','request_revisions','reject','decline','osf_accept','osf_reject')
           AND e.superseded_by IS NULL
         GROUP BY a.uid
       ) d ON d.uid = m.id
       ORDER BY active DESC, last30 DESC, here DESC, osf DESC, m.name COLLATE NOCASE`,
    )
    .all<Omit<ModeratorRow, 'active' | 'osfLinked'> & { active: number; osfLinked: number }>()
  return results.map((m) => ({ ...m, active: !!m.active, osfLinked: !!m.osfLinked }))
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

/**
 * The last day OSF's weekly history covers (the Sunday ending its last week), or null without
 * an import. A daily series before then would show OSF's days as empty, so the overview draws
 * a custom range that reaches back before it by week or month instead.
 */
export async function osfHistoryEnds(db: D1Database): Promise<string | null> {
  const row = await db
    .prepare(
      `SELECT date(json_extract(value, '$[#-1].period'), '+6 days') AS until
       FROM osf_records WHERE key = 'moderation_stats_weekly'`,
    )
    .first<{ until: string | null }>()
  return row?.until ?? null
}

export async function overviewTrends(db: D1Database, unit: TrendUnit): Promise<TrendRow[]> {
  const key =
    unit === 'week' ? 'moderation_stats_weekly' : unit === 'month' ? 'moderation_stats' : null
  const [osf, submitted, decided] = await db.batch([
    key
      ? db.prepare('SELECT value FROM osf_records WHERE key = ?').bind(key)
      : db.prepare('SELECT NULL AS value'),
    db.prepare(
      `SELECT ${periodOf(unit, 'submitted_at')} AS period, count(*) AS n FROM submissions
       WHERE source = 'native' AND submitted_at IS NOT NULL GROUP BY period`,
    ),
    // From this site's submissions out to their decisions (events_entity_idx), never a scan of
    // the event log, which is mostly OSF's history.
    db.prepare(
      `SELECT ${periodOf(unit, 'e.created_at')} AS period, e.kind, e.actor_id AS actor,
         (julianday(e.created_at) - julianday(s.submitted_at)) * 24 AS hours
       FROM submissions s CROSS JOIN events e
         ON e.entity_type = 'submission' AND e.entity_id = s.id
       WHERE s.source = 'native' AND e.kind IN ${DECISIONS} AND e.superseded_by IS NULL`,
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
        declined: 0,
        medianHours: null,
        moderators: 0,
        medians: [],
        actors: new Set(),
      }
      rows.set(period, r)
    }
    return r
  }

  const raw = (osf!.results[0] as { value: string | null } | undefined)?.value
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
    else if (d.kind === 'decline') r.declined++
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

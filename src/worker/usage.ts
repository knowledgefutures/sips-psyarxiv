/**
 * Views and downloads: OSF's counts for imported versions, merged with what this site counts.
 *
 * Recording. A preprint page reports a `view` once it has rendered (`POST /api/usage`, from the
 * page), so readers moving around inside the site count and crawlers that run no script don't.
 * A file request (`/preprint/<id>/v<n>.pdf`, `/files/*`) records a `download`, or a `read` when the page's own viewer asked for the file
 * (`?read=1`), once per request that starts at the file's first byte, so a PDF viewer's range
 * requests count once. Each is one `usage_events` row, written after the response.
 *
 * Counting. The cron rolls new events up into `usage_daily`: per version, kind and day, bots
 * left out, a visitor's repeat within 30 seconds counted once (COUNTER's double-click rule),
 * and distinct visitors as `uniq`. Only versions in the catalog count, and one IP address
 * counts at most `PER_SOURCE_CAP` times per version, kind and day, however many user agents
 * it sends, so a script can't inflate a preprint's numbers from one machine. Events are kept
 * 40 days, so a changed rule can be re-applied to recent days. Staff views are recorded with
 * a flag and still counted.
 *
 * Totals. A version's views are OSF's (frozen at the last snapshot) plus ours; its downloads
 * are OSF's plus our downloads and in-page reads.
 */
import type { Context } from 'hono'

import { isModerator } from '~/shared/roles'

import type { UsageKind } from '../db/schema'
import { sha256Hex } from './crypto'
import type { AppEnv, WorkerEnv } from './env'
import { now } from './http'

/** Events older than this are deleted once rolled up. */
const KEEP_DAYS = 40

/**
 * The most one IP address adds to a version's count of one kind in a day. High enough for a
 * class or a lab behind one address reading the same preprint, low enough that a script on one
 * machine moves nothing.
 */
export const PER_SOURCE_CAP = 20

/**
 * Events written per IP address per minute in one isolate before the rest are dropped unwritten.
 * Keeps a flood of reports from filling the table; the cap above keeps the counts right.
 */
const WRITES_PER_MINUTE = 30
const recentWrites = new Map<string, { minute: number; n: number }>()

/** False once this address has written `WRITES_PER_MINUTE` events this minute. */
export function underWriteLimit(source: string, at = Date.now()): boolean {
  const minute = Math.floor(at / 60_000)
  const seen = recentWrites.get(source)
  if (!seen || seen.minute !== minute) {
    if (recentWrites.size > 10_000) recentWrites.clear()
    recentWrites.set(source, { minute, n: 1 })
    return true
  }
  seen.n += 1
  return seen.n <= WRITES_PER_MINUTE
}

/**
 * User agents that are not readers: crawlers, link checkers, scripts and HTTP libraries. The
 * common entries of the COUNTER-Robots list, kept short. Their requests are not recorded
 * (`recordUsage`); rows from before that carry `bot = 1` and are never counted.
 */
const BOT_UA =
  /bot|crawl|spider|slurp|archiver|scrap|fetch|monitor|preview|headless|phantom|lighthouse|curl|wget|python|java\/|okhttp|go-http|httpclient|libwww|axios|node-fetch|undici|ruby|perl|php|scholar|semantic|zotero|mendeley|citeulike|facebookexternalhit|embedly|whatsapp|slackbot|discordbot|telegrambot/i

export function isBot(userAgent: string | undefined): boolean {
  return !userAgent || BOT_UA.test(userAgent)
}

/**
 * A request for a file counts when it starts at the first byte: no Range, or `bytes=0-…`.
 * HEAD requests never do.
 */
export function countsAsFetch(method: string, range: string | undefined): boolean {
  if (method !== 'GET') return false
  return !range || /^bytes=0-/.test(range.trim())
}

/**
 * A report sent by one of this site's pages: browsers send `Origin` on every POST and
 * `Sec-Fetch-Site` on most, and a page on another site can't set either to ours.
 */
export function fromOwnPage(
  origin: string | undefined,
  fetchSite: string | undefined,
  url: string,
): boolean {
  if (fetchSite && fetchSite !== 'same-origin') return false
  if (!origin) return false
  try {
    return new URL(origin).host === new URL(url).host
  } catch {
    return false
  }
}

/**
 * The address a request is counted under. An IPv6 customer holds a whole /64, so one machine
 * could otherwise be a new source on every request, past the per-source cap and the write limit.
 */
export function sourceAddress(ip: string): string {
  return ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip
}

/** A day's pseudonym for one IP and user agent; tomorrow's differs, and neither reveals the IP. */
export async function visitorId(
  secret: string,
  day: string,
  ip: string,
  userAgent: string,
): Promise<string> {
  return (await sha256Hex(`${secret}|${day}|${sourceAddress(ip)}|${userAgent}`)).slice(0, 20)
}

function referrerHost(ref: string | undefined): string | null {
  if (!ref) return null
  try {
    return new URL(ref).host || null
  } catch {
    return null
  }
}

/** Record one view, read or download, after the response. Never throws into the request. */
export function recordUsage(
  c: Context<AppEnv>,
  e: { preprintId: string; version: number; kind: UsageKind },
): void {
  const ua = c.req.header('User-Agent') ?? ''
  // A crawler's request is never counted, so it is not written either: a row per page and file
  // a crawler takes would be most of the table, each a write at the primary, and the roll-up
  // below would read them all only to leave them out.
  if (isBot(ua)) return
  const work = (async () => {
    const at = now()
    const day = at.slice(0, 10)
    const ip = c.req.header('CF-Connecting-IP') ?? ''
    const cf = (c.req.raw as { cf?: { country?: string } }).cf
    const ref = referrerHost(c.req.header('Referer'))
    const host = new URL(c.req.url).host
    const source = await visitorId(c.env.SESSION_SECRET, day, ip, '')
    if (!underWriteLimit(source)) return
    await c.env.DB.prepare(
      `INSERT INTO usage_events
         (at, day, preprint_id, version, kind, visitor, source, host, country, referrer, bot, staff)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        at,
        day,
        e.preprintId,
        e.version,
        e.kind,
        await visitorId(c.env.SESSION_SECRET, day, ip, ua),
        source,
        host,
        cf?.country ?? null,
        // Our own pages as referrer say nothing; keep only outside ones.
        ref === host ? null : ref,
        0,
        isModerator(c.get('user')?.role) ? 1 : 0,
      )
      .run()
  })().catch((err) => console.error('[usage] record failed', err))
  try {
    c.executionCtx.waitUntil(work)
  } catch {
    // No execution context (tests): the promise runs on its own.
  }
}

/** `abc12_v3` → `{ preprintId: 'abc12', version: 3 }`. */
export function splitOsfVersionId(id: string): { preprintId: string; version: number } | null {
  const m = /^([0-9a-z]+)_v(\d+)$/.exec(id)
  return m ? { preprintId: m[1]!, version: Number(m[2]) } : null
}

/** What counts, per version, kind and day, over the events `where` keeps; `?2` is the cap. */
const countsSql = (where: string) => `
  SELECT preprint_id, version, kind, day, sum(total) AS total, sum(uniq) AS uniq FROM (
    SELECT e.preprint_id, e.version, e.kind, e.day,
      min(count(DISTINCT e.visitor || ':' || (CAST(strftime('%s', e.at) AS INTEGER) / 30)), ?2)
        AS total,
      min(count(DISTINCT e.visitor), ?2) AS uniq
    FROM usage_events e
    CROSS JOIN preprint_versions v ON v.preprint_id = e.preprint_id AND v.version = e.version
    WHERE ${where} AND e.bot = 0
    GROUP BY e.preprint_id, e.version, e.kind, e.day, coalesce(e.source, e.visitor)
  )
  GROUP BY preprint_id, version, kind, day`

/** The `catalog_aggregates` row holding the last event id rolled up. */
export const USAGE_CURSOR = 'usage_cursor'

/** The last event id rolled up; without a cursor yet, start at day `?1`. */
const SINCE = `coalesce(
  (SELECT CAST(value AS INTEGER) FROM catalog_aggregates WHERE key = '${USAGE_CURSOR}'),
  (SELECT min(id) - 1 FROM usage_events WHERE day >= ?1),
  (SELECT max(id) FROM usage_events),
  0)`

/** Every version, kind and day with an event since the last roll-up. */
const TOUCHED = `SELECT preprint_id, version, kind, day FROM usage_events WHERE id > ${SINCE}`

/** All events of those, read through the day index. */
const OF_TOUCHED = `e.day IN (SELECT day FROM (${TOUCHED}))
  AND (e.preprint_id, e.version, e.kind, e.day) IN (${TOUCHED})`

/**
 * Recount only the version, kind and days with events past the cursor, writing changed rows.
 * The cursor is an event id, given in commit order, so late writes and missed runs are caught.
 */
export async function rollUpUsage(db: D1Database, bootstrapDay: string): Promise<void> {
  await db.batch([
    db
      .prepare(
        `INSERT INTO usage_daily (preprint_id, version, kind, day, total, uniq)
         ${countsSql(OF_TOUCHED)}
         ON CONFLICT (preprint_id, version, kind, day) DO UPDATE
           SET total = excluded.total, uniq = excluded.uniq
           WHERE usage_daily.total IS NOT excluded.total OR usage_daily.uniq IS NOT excluded.uniq`,
      )
      .bind(bootstrapDay, PER_SOURCE_CAP),
    // A version taken out of the catalog no longer counts on the days being counted.
    db
      .prepare(
        `DELETE FROM usage_daily WHERE day IN (SELECT day FROM (${TOUCHED}))
           AND NOT EXISTS (SELECT 1 FROM preprint_versions v
             WHERE v.preprint_id = usage_daily.preprint_id AND v.version = usage_daily.version)`,
      )
      .bind(bootstrapDay),
    db
      .prepare(
        `INSERT INTO catalog_aggregates (key, value, computed_at)
         SELECT '${USAGE_CURSOR}', CAST(id AS TEXT), datetime('now') FROM usage_events
         WHERE id = (SELECT max(id) FROM usage_events) AND id > ${SINCE}
         ON CONFLICT (key) DO UPDATE SET value = excluded.value, computed_at = excluded.computed_at`,
      )
      .bind(bootstrapDay),
    db.prepare(`DELETE FROM usage_events WHERE day < date('now', ?)`).bind(`-${KEEP_DAYS} days`),
  ])
}

/** Recount whole days from their events, for repairs and tests; the cron never does. */
export async function recountUsageDays(db: D1Database, days: string[]): Promise<void> {
  const stmts: D1PreparedStatement[] = []
  for (const day of days) {
    stmts.push(
      db.prepare('DELETE FROM usage_daily WHERE day = ?').bind(day),
      db
        .prepare(
          `INSERT INTO usage_daily (preprint_id, version, kind, day, total, uniq)
           ${countsSql('e.day = ?1')}`,
        )
        .bind(day, PER_SOURCE_CAP),
    )
  }
  await db.batch(stmts)
}

/** Every ten minutes of the cron. */
export async function refreshUsage(env: WorkerEnv, at = new Date()): Promise<void> {
  if (at.getUTCMinutes() % 10 !== 0) return
  const yesterday = new Date(at.getTime() - 86_400_000).toISOString().slice(0, 10)
  try {
    await rollUpUsage(env.DB, yesterday)
  } catch (err) {
    console.error('[usage] roll-up failed', err)
  }
}

// --- Reading -----------------------------------------------------------------

export interface UsageCounts {
  views: number
  downloads: number
}

export interface VersionMetrics extends UsageCounts {
  /** OSF's counts for this version, or null when there are none (native, or not yet loaded). */
  osf: UsageCounts | null
  /** This site's: page views, file downloads, and in-page reads (counted in `downloads`). */
  site: { views: number; downloads: number; reads: number }
}

export interface PreprintMetrics extends UsageCounts {
  osf: (UsageCounts & { capturedAt: string }) | null
  site: { views: number; downloads: number; reads: number }
}

export interface OsfMetricRow {
  version: number
  views: number
  downloads: number
  captured_at: string
}
export interface SiteMetricRow {
  version: number
  kind: UsageKind
  n: number
}

/** The statements `metricsFor` reads, for a caller's batch. */
export function metricsStatements(db: D1Database, preprintId: string): D1PreparedStatement[] {
  return [
    db
      // Only versions in the catalog: the scrape also holds OSF's pending and rejected ones.
      .prepare(
        `SELECT m.version, m.views, m.downloads, m.captured_at FROM osf_metrics m
         JOIN preprint_versions v
           ON v.preprint_id = m.preprint_id AND v.version = m.version AND v.osf_id = m.osf_id
         WHERE m.preprint_id = ?`,
      )
      .bind(preprintId),
    db
      .prepare(
        `SELECT version, kind, sum(total) AS n FROM usage_daily WHERE preprint_id = ?
         GROUP BY version, kind`,
      )
      .bind(preprintId),
  ]
}

/** Merge OSF's and this site's counts, per version and for the work. */
export function mergeMetrics(
  osfRows: OsfMetricRow[],
  siteRows: SiteMetricRow[],
): { total: PreprintMetrics; byVersion: Map<number, VersionMetrics> } {
  const byVersion = new Map<number, VersionMetrics>()
  const get = (version: number) => {
    let m = byVersion.get(version)
    if (!m) {
      m = { views: 0, downloads: 0, osf: null, site: { views: 0, downloads: 0, reads: 0 } }
      byVersion.set(version, m)
    }
    return m
  }
  let capturedAt: string | null = null
  for (const r of osfRows) {
    const m = get(r.version)
    m.osf = { views: r.views, downloads: r.downloads }
    if (!capturedAt || r.captured_at > capturedAt) capturedAt = r.captured_at
  }
  for (const r of siteRows) {
    const m = get(r.version)
    if (r.kind === 'view') m.site.views += r.n
    else if (r.kind === 'read') m.site.reads += r.n
    else m.site.downloads += r.n
  }
  const total: PreprintMetrics = {
    views: 0,
    downloads: 0,
    osf: null,
    site: { views: 0, downloads: 0, reads: 0 },
  }
  for (const m of byVersion.values()) {
    m.views = (m.osf?.views ?? 0) + m.site.views
    m.downloads = (m.osf?.downloads ?? 0) + m.site.downloads + m.site.reads
    total.views += m.views
    total.downloads += m.downloads
    total.site.views += m.site.views
    total.site.downloads += m.site.downloads
    total.site.reads += m.site.reads
    if (m.osf) {
      total.osf ??= { views: 0, downloads: 0, capturedAt: capturedAt! }
      total.osf.views += m.osf.views
      total.osf.downloads += m.osf.downloads
    }
  }
  return { total, byVersion }
}

/** Catalog-wide figures for /stats. */
export async function usageStats(db: D1Database) {
  const [osf, site, monthly, top] = await db.batch([
    db.prepare(
      // Catalog versions only (the scrape also holds OSF's pending and rejected versions).
      `SELECT count(m.osf_id) AS versions, coalesce(sum(m.views), 0) AS views,
         coalesce(sum(m.downloads), 0) AS downloads, max(m.captured_at) AS capturedAt,
         count(*) AS importedVersions, count(m.osf_id) AS countedVersions
       FROM preprint_versions v LEFT JOIN osf_metrics m ON m.osf_id = v.osf_id
       WHERE v.osf_id IS NOT NULL`,
    ),
    db.prepare(
      `SELECT coalesce(sum(CASE WHEN kind = 'view' THEN total END), 0) AS views,
         coalesce(sum(CASE WHEN kind = 'download' THEN total END), 0) AS downloads,
         coalesce(sum(CASE WHEN kind = 'read' THEN total END), 0) AS reads,
         min(day) AS since
       FROM usage_daily`,
    ),
    db.prepare(
      `SELECT substr(day, 1, 7) AS month,
         coalesce(sum(CASE WHEN kind = 'view' THEN total END), 0) AS views,
         coalesce(sum(CASE WHEN kind != 'view' THEN total END), 0) AS downloads
       FROM usage_daily GROUP BY month ORDER BY month`,
    ),
    // Most downloaded published preprints, OSF and site together, all versions.
    db.prepare(
      `WITH t AS (
         SELECT m.preprint_id, m.views AS v, m.downloads AS d FROM osf_metrics m
         JOIN preprint_versions pv
           ON pv.preprint_id = m.preprint_id AND pv.version = m.version AND pv.osf_id = m.osf_id
         UNION ALL
         SELECT preprint_id, CASE WHEN kind = 'view' THEN total ELSE 0 END,
           CASE WHEN kind != 'view' THEN total ELSE 0 END FROM usage_daily
       ), s AS (
         SELECT preprint_id, sum(v) AS views, sum(d) AS downloads FROM t
         GROUP BY preprint_id ORDER BY downloads DESC LIMIT 40
       )
       SELECT p.id, p.title, p.first_posted_at AS firstPostedAt, s.views, s.downloads
       FROM s JOIN preprints p ON p.id = s.preprint_id
       WHERE p.state = 'published' ORDER BY s.downloads DESC LIMIT 10`,
    ),
  ])
  const o = osf!.results[0] as {
    /** Catalog versions with OSF counts. */
    versions: number
    views: number
    downloads: number
    capturedAt: string | null
    /** Catalog versions imported from OSF, and how many of them have OSF counts so far. */
    importedVersions: number
    countedVersions: number
  }
  const s = site!.results[0] as {
    views: number
    downloads: number
    reads: number
    since: string | null
  }
  return {
    views: o.views + s.views,
    downloads: o.downloads + s.downloads + s.reads,
    osf: o.versions ? o : null,
    site: s,
    monthly: monthly!.results as { month: string; views: number; downloads: number }[],
    mostDownloaded: top!.results as {
      id: string
      title: string
      firstPostedAt: string | null
      views: number
      downloads: number
    }[],
  }
}

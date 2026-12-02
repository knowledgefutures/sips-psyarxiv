/**
 * Every preprint, for staff: posted and withdrawn, imported and submitted here, with what is
 * open on each (a new version waiting for a decision, a withdrawal request). The text search is
 * the catalog's (FTS, the /help/search syntax); an ID, a DOI or OSF link, or a submitter's email
 * finds that preprint directly.
 *
 * Cost (measured on production, 2026-11-23, 57k preprints): computing each row's extras (its
 * subject, a waiting version, a withdrawal request) before sorting read 369k rows and took 1.1 s
 * a page. So a page is picked first, by index (`preprints_posted_idx`), and only its 50 rows get
 * the extras; the tab totals come from the stored catalog counts; and a filtered total is
 * counted only up to COUNT_CAP.
 */
import { aggregate } from '../catalog/aggregates'
import { build } from '../catalog/search'
import { computeStats } from '../catalog/stats'
import type { WorkerEnv } from '../env'
import { HttpError } from '../http'

/** A filtered total is counted this far and then shown as "5,000+". */
export const COUNT_CAP = 5000

export const STAFF_PREPRINT_STATUSES = [
  'all',
  'published',
  'withdrawn',
  /** Withdrawn with the files removed here (not on OSF): what an admin may purge. */
  'removed',
  'version',
] as const
export type StaffPreprintStatus = (typeof STAFF_PREPRINT_STATUSES)[number]

export interface StaffPreprintParams {
  q?: string | undefined
  status: StaffPreprintStatus
  source?: 'osf' | 'native' | undefined
  subject?: string | undefined
  year?: number | undefined
  has?: 'journal' | 'withdrawal' | undefined
  sort: 'newest' | 'oldest' | 'title' | 'relevance'
  page: number
  perPage: number
}

export interface StaffPreprintRow {
  id: string
  title: string
  state: 'published' | 'withdrawn'
  /** Withdrawn with its files removed; with the category, for staff. */
  filesRemoved: boolean
  removalCategory: string | null
  purged: boolean
  version: number
  firstPostedAt: string | null
  versionPostedAt: string | null
  withdrawnAt: string | null
  source: 'osf' | 'native'
  firstAuthor: string | null
  authorCount: number
  subject: string | null
  publicationDoi: string | null
  pendingVersion: number | null
  withdrawalPending: boolean
}

/** A preprint's ID (`c42qt`), or one inside a DOI or OSF link (`10.31234/osf.io/c42qt_v2`). */
export function preprintIdIn(text: string): string | null {
  const t = text.trim()
  if (/^[a-z0-9]{5}$/i.test(t)) return t.toLowerCase()
  const m = /(?:osf\.io\/|preprints?\/|psyarxiv\/)([a-z0-9]{5})(?:_v\d+)?(?:$|[/?#])/i.exec(t)
  return m ? m[1]!.toLowerCase() : null
}

const PENDING_VERSION = `(SELECT max(s.version) FROM submissions s
  WHERE s.preprint_id = p.id AND s.state = 'pending' AND s.source = 'native')`
const WITHDRAWAL_PENDING = `EXISTS (SELECT 1 FROM withdrawal_requests w
  WHERE w.preprint_id = p.id AND w.state = 'pending' AND w.source = 'native')`
/** Withdrawn with the files removed on this site; OSF's own withdrawals are left out. */
const FILES_REMOVED_HERE = `p.state = 'withdrawn' AND p.removed_at IS NOT NULL
  AND p.removal_category != 'osf'`
/** As filters: the few preprints with something waiting, found from the waiting side. */
const HAS_PENDING_VERSION = `p.id IN (SELECT preprint_id FROM submissions
  WHERE state = 'pending' AND source = 'native' AND preprint_id IS NOT NULL)`
const HAS_WITHDRAWAL = `p.id IN (SELECT preprint_id FROM withdrawal_requests
  WHERE state = 'pending' AND source = 'native')`

export async function staffPreprints(env: WorkerEnv, p: StaffPreprintParams) {
  const text = p.q?.trim() ?? ''
  // Five letters alone may be a word ("sleep") as well as an ID: an ID only if that preprint
  // exists. In a DOI or OSF link it is always an ID.
  let id = text ? preprintIdIn(text) : null
  if (id && id === text.toLowerCase()) {
    const found = await env.DB.prepare('SELECT 1 FROM preprints WHERE id = ?').bind(id).first()
    if (!found) id = null
  }
  const email = !id && /^[^\s@]+@[^\s@]+$/.test(text) ? text.toLowerCase() : null
  const built = build({
    q: id || email ? undefined : text || undefined,
    state:
      p.status === 'published' || p.status === 'withdrawn'
        ? p.status
        : p.status === 'removed'
          ? 'withdrawn'
          : 'all',
    includePurged: true,
    subject: p.subject ? [p.subject] : undefined,
    yearFrom: p.year,
    yearTo: p.year,
  })
  const where = [...built.where]
  const binds = [...built.binds]
  if (id) {
    where.push('p.id = ?')
    binds.push(id)
  }
  if (email) {
    where.push('p.submitter_id IN (SELECT id FROM users WHERE lower(email) = ?)')
    binds.push(email)
  }
  if (p.status === 'version') where.push(HAS_PENDING_VERSION)
  if (p.status === 'removed') where.push(FILES_REMOVED_HERE)
  if (p.source) {
    where.push('p.source = ?')
    binds.push(p.source)
  }
  if (p.has === 'journal') where.push('p.publication_doi IS NOT NULL')
  if (p.has === 'withdrawal') where.push(HAS_WITHDRAWAL)

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const order =
    p.sort === 'relevance' && built.match
      ? 'bm25(preprints_fts, 10, 4, 6, 5, 2)'
      : p.sort === 'oldest'
        ? 'p.first_posted_at ASC, p.seq ASC'
        : p.sort === 'title'
          ? 'p.title COLLATE NOCASE ASC'
          : 'p.version_posted_at DESC, p.seq DESC'
  const offset = (p.page - 1) * p.perPage
  if (offset > 10_000) throw new HttpError(400, 'Narrow the search to see further results')
  // Status alone is a tab, whose count is stored; anything more is counted here.
  const filtered = !!(text || p.source || p.subject || p.year || p.has)

  // The page's ids, in order, read from the index; then their rows and extras.
  const [picked, count] = await env.DB.batch([
    env.DB.prepare(
      `SELECT p.id FROM ${built.from} ${whereSql} ORDER BY ${order} LIMIT ? OFFSET ?`,
    ).bind(...binds, p.perPage, offset),
    filtered
      ? env.DB.prepare(
          `SELECT count(*) AS n FROM (SELECT 1 FROM ${built.from} ${whereSql} LIMIT ${COUNT_CAP + 1})`,
        ).bind(...binds)
      : env.DB.prepare('SELECT NULL AS n'),
  ])
  const ids = (picked!.results as { id: string }[]).map((r) => r.id)
  const rows = ids.length
    ? (
        await env.DB.prepare(
          `SELECT p.id, p.title, p.state, p.current_version AS version,
             p.first_posted_at AS firstPostedAt, p.version_posted_at AS versionPostedAt,
             p.withdrawn_at AS withdrawnAt, p.source, p.first_author AS firstAuthor,
             p.removed_at IS NOT NULL AS filesRemoved, p.removal_category AS removalCategory,
             p.purged_at IS NOT NULL AS purged,
             p.author_count AS authorCount, p.publication_doi AS publicationDoi,
             (SELECT s.name FROM preprint_subjects ps JOIN subjects s ON s.id = ps.subject_id
                WHERE ps.preprint_id = p.id ORDER BY s.depth DESC, s.name LIMIT 1) AS subject,
             ${PENDING_VERSION} AS pendingVersion,
             ${WITHDRAWAL_PENDING} AS withdrawalPending
           FROM preprints p WHERE p.id IN (SELECT value FROM json_each(?))`,
        )
          .bind(JSON.stringify(ids))
          .all<
            Omit<StaffPreprintRow, 'withdrawalPending' | 'filesRemoved' | 'purged'> & {
              withdrawalPending: number
              filesRemoved: number
              purged: number
            }
          >()
      ).results
    : []
  const byId = new Map(rows.map((r) => [r.id, r]))
  const counted = (count!.results[0] as { n: number | null } | undefined)?.n ?? null
  return {
    /** The preprint the search named by ID or DOI, if it did. */
    exactId: id,
    /** Null when unfiltered: the tab's count is the total. */
    total: counted == null ? null : Math.min(counted, COUNT_CAP),
    capped: counted != null && counted > COUNT_CAP,
    page: p.page,
    perPage: p.perPage,
    results: ids
      .map((i) => byId.get(i))
      .filter((r) => r != null)
      .map(
        (r): StaffPreprintRow => ({
          ...r,
          withdrawalPending: !!r.withdrawalPending,
          filesRemoved: !!r.filesRemoved,
          purged: !!r.purged,
        }),
      ),
  }
}

/**
 * Counts for the status tabs. Posted and withdrawn are the stored catalog totals (recounted
 * within the hour after a change, `catalog/aggregates.ts`); waiting versions are counted live.
 */
export async function staffPreprintCounts(env: WorkerEnv) {
  const [stats, version, removed] = await Promise.all([
    aggregate(env.DB, 'stats', () => computeStats(env.DB)),
    env.DB.prepare(
      `SELECT count(DISTINCT preprint_id) AS n FROM submissions
       WHERE state = 'pending' AND source = 'native' AND preprint_id IS NOT NULL`,
    ).first<{ n: number }>(),
    env.DB.prepare(`SELECT count(*) AS n FROM preprints p WHERE ${FILES_REMOVED_HERE}`).first<{
      n: number
    }>(),
  ])
  const totals = stats.totals as { published?: number; withdrawn?: number } | null
  const published = Number(totals?.published ?? 0)
  const withdrawn = Number(totals?.withdrawn ?? 0)
  return {
    all: published + withdrawn,
    published,
    withdrawn,
    removed: removed?.n ?? 0,
    version: version?.n ?? 0,
  }
}

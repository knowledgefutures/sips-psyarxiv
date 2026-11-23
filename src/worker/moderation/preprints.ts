import { build } from '../catalog/search'
import type { WorkerEnv } from '../env'
/**
 * Every preprint, for staff: posted and withdrawn, imported and submitted here, with what is
 * open on each (a new version waiting for a decision, a withdrawal request). The text search is
 * the catalog's (FTS, the /help/search syntax); an ID, a DOI or OSF link, or a submitter's email
 * finds that preprint directly.
 */
import { HttpError } from '../http'

export const STAFF_PREPRINT_STATUSES = ['all', 'published', 'withdrawn', 'version'] as const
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
    state: p.status === 'published' || p.status === 'withdrawn' ? p.status : 'all',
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
  if (p.status === 'version') where.push(`${PENDING_VERSION} IS NOT NULL`)
  if (p.source) {
    where.push('p.source = ?')
    binds.push(p.source)
  }
  if (p.has === 'journal') where.push('p.publication_doi IS NOT NULL')
  if (p.has === 'withdrawal') where.push(WITHDRAWAL_PENDING)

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

  const [count, rows] = await env.DB.batch([
    env.DB.prepare(`SELECT count(*) AS n FROM ${built.from} ${whereSql}`).bind(...binds),
    env.DB.prepare(
      `SELECT p.id, p.title, p.state, p.current_version AS version,
         p.first_posted_at AS firstPostedAt, p.version_posted_at AS versionPostedAt,
         p.withdrawn_at AS withdrawnAt, p.source, p.first_author AS firstAuthor,
         p.author_count AS authorCount, p.publication_doi AS publicationDoi,
         (SELECT s.name FROM preprint_subjects ps JOIN subjects s ON s.id = ps.subject_id
            WHERE ps.preprint_id = p.id ORDER BY s.depth DESC, s.name LIMIT 1) AS subject,
         ${PENDING_VERSION} AS pendingVersion,
         ${WITHDRAWAL_PENDING} AS withdrawalPending
       FROM ${built.from} ${whereSql}
       ORDER BY ${order} LIMIT ? OFFSET ?`,
    ).bind(...binds, p.perPage, offset),
  ])
  return {
    /** The preprint the search named by ID or DOI, if it did. */
    exactId: id,
    total: (count!.results[0] as { n: number } | undefined)?.n ?? 0,
    page: p.page,
    perPage: p.perPage,
    results: (
      rows!.results as (Omit<StaffPreprintRow, 'withdrawalPending'> & {
        withdrawalPending: number
      })[]
    ).map((r): StaffPreprintRow => ({ ...r, withdrawalPending: !!r.withdrawalPending })),
  }
}

/** Counts for the status tabs, over the whole catalog. */
export async function staffPreprintCounts(env: WorkerEnv) {
  const row = await env.DB.prepare(
    `SELECT count(*) AS total,
       sum(state = 'published') AS published,
       sum(state = 'withdrawn') AS withdrawn,
       (SELECT count(DISTINCT preprint_id) FROM submissions
          WHERE preprint_id IS NOT NULL AND state = 'pending' AND source = 'native') AS version
     FROM preprints`,
  ).first<{ total: number; published: number; withdrawn: number; version: number }>()
  return {
    all: row?.total ?? 0,
    published: row?.published ?? 0,
    withdrawn: row?.withdrawn ?? 0,
    version: row?.version ?? 0,
  }
}

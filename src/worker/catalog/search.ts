import type { PreprintState } from '~/db/schema'
/**
 * Catalog reads: search with filters and facets, single records, authors, subjects.
 *
 * Raw SQL rather than Drizzle: the FTS5 MATCH, bm25() and snippet() don't fit its builder,
 * and these queries are the hot path for both the site and the API. Lists of ids go through
 * `json_each(?)` so a page of 100 results binds one parameter, not 100 (D1 caps a statement at
 * 100 bound parameters — see ../d1.ts).
 */
import { documentKind } from '~/shared/documents'
import { normalizeOrcid } from '~/shared/orcid'
import { parseFileHistory } from '~/shared/osf-files'
import { preprintPdfPath } from '~/shared/preprint-urls'
import { readSupplements, type SupplementLink } from '~/shared/supplements'
import { displayTitle } from '~/shared/withdrawal'

import { jsonList } from '../d1'
import type { WorkerEnv } from '../env'
import { fileUrl as ownFileUrl, osfCopyUrl } from '../files'
import { HttpError } from '../http'
import {
  mergeMetrics,
  metricsStatements,
  type OsfMetricRow,
  type PreprintMetrics,
  type SiteMetricRow,
  type VersionMetrics,
} from '../usage'
import { aggregate, storedAggregate } from './aggregates'
import { HAS_OWN_RECORD } from './own-record'
import { QuerySyntaxError, toFts } from './query'

export const SORTS = ['relevance', 'newest', 'oldest', 'title'] as const
export type Sort = (typeof SORTS)[number]

export interface SearchParams {
  q?: string | undefined
  /** Subject ids; a parent includes its descendants. */
  subject?: string[] | undefined
  license?: string[] | undefined
  /** First-posted year range, inclusive. */
  yearFrom?: number | undefined
  yearTo?: number | undefined
  /** First-posted date range, YYYY-MM-DD, inclusive. */
  from?: string | undefined
  to?: string | undefined
  hasData?: boolean | undefined
  hasPrereg?: boolean | undefined
  author?: string | undefined
  language?: string | undefined
  /** `published` (default), `withdrawn`, or `all`. A purged preprint is in no list. */
  state?: 'published' | 'withdrawn' | 'all' | undefined
  /** Staff lists: purged preprints too. */
  includePurged?: boolean | undefined
  sort?: Sort | undefined
  page?: number | undefined
  perPage?: number | undefined
  /** Facet counts are extra queries; the API asks for them only when requested. */
  facets?: boolean | undefined
}

export interface AuthorRef {
  id: string
  name: string
  /** Stored parts: from the author's own submission, or OSF's names for its users. */
  givenName: string | null
  familyName: string | null
  orcid: string | null
  /** OSF verified the ORCID (the user signed in with it). */
  orcidVerified: boolean
  /**
   * In a version's record, the affiliation as the authors gave it for that version. In lists,
   * and for a version imported from OSF, the institution on the person's OSF profile.
   */
  affiliation: string | null
  /** The affiliation's ROR id (`https://ror.org/…`), when given for the version. */
  affiliationRor: string | null
}

export interface PreprintSummary {
  id: string
  title: string
  abstract: string | null
  /** Search-term highlights in the abstract, HTML-escaped, with <mark>. Only with a query. */
  snippet: string | null
  state: PreprintState
  version: number
  doi: string | null
  publicationDoi: string | null
  firstPostedAt: string | null
  versionPostedAt: string | null
  license: { id: string; name: string } | null
  authors: AuthorRef[]
  authorCount: number
  subjects: { id: string; name: string }[]
  tags: string[]
  hasData: boolean
  hasPrereg: boolean
  language: string
  url: string
}

export interface Facets {
  years: { year: number; count: number }[]
  /**
   * Empty, with `subjectsCounted` false, when the search matches more than
   * `SUBJECT_FACET_MAX` preprints: counting each one's subjects is the costliest part of a
   * broad search.
   */
  subjects: { id: string; name: string; parentId: string | null; count: number }[]
  subjectsCounted?: boolean
  licenses: { id: string; name: string; count: number }[]
  hasData: number
  hasPrereg: number
}

export interface SearchResult {
  total: number
  page: number
  perPage: number
  results: PreprintSummary[]
  facets?: Facets
  /** The FTS5 expression the query became, for the "how was this searched" note. */
  interpreted: string | null
}

/** bm25 weights per FTS column: title, abstract, author, tag, subject. Documented on /help/search. */
export const BM25_WEIGHTS = [10, 4, 6, 5, 2] as const

const MARK_OPEN = '\u0002'
const MARK_CLOSE = '\u0003'

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function markSnippet(raw: string | null): string | null {
  if (!raw) return null
  return escapeHtml(raw).split(MARK_OPEN).join('<mark>').split(MARK_CLOSE).join('</mark>')
}

export interface Built {
  from: string
  where: string[]
  binds: unknown[]
  match: string | null
}

/** The FROM/WHERE shared by the result query and every facet query. */
/**
 * `author=` takes an author id (`osf:ph9rr`, or a native one), an ORCID iD (with or without
 * https://orcid.org/), or a bare OSF user id. Braces copied from the docs' `{id}` are dropped.
 * An ORCID matches every catalog person carrying it.
 */
export function authorFilter(raw: string): { orcid: string } | { personId: string } {
  const v = raw
    .trim()
    .replace(/^\{(.*)\}$/, '$1')
    .trim()
  if (/^(https?:\/\/(www\.)?orcid\.org\/)?\d{4}-?\d{4}-?\d{4}-?\d{3}[\dX]$/i.test(v)) {
    const orcid = normalizeOrcid(v)
    if (orcid) return { orcid }
  }
  if (/^[a-z0-9]{5}$/i.test(v)) return { personId: `osf:${v.toLowerCase()}` }
  return { personId: v }
}

export function build(p: SearchParams): Built {
  const where: string[] = []
  const binds: unknown[] = []
  let match: string | null = null
  try {
    match = p.q ? toFts(p.q) : null
  } catch (err) {
    if (err instanceof QuerySyntaxError) throw new HttpError(400, err.message)
    throw err
  }

  let from = 'preprints p'
  if (match) {
    // CROSS JOIN pins the join order: SQLite must walk the FTS matches and look each preprint
    // up, never scan preprints and re-run the MATCH per row (10 s instead of 10 ms on the
    // facet queries, measured).
    from = 'preprints_fts f CROSS JOIN preprints p ON p.seq = f.rowid'
    where.push('preprints_fts MATCH ?')
    binds.push(match)
  }

  const state = p.state ?? 'published'
  if (state !== 'all') {
    // With an author filter, `+` keeps SQLite off the state index: it would otherwise walk every
    // published preprint and test each against the author's list (53,256 rows read for an
    // author of 15, on production 2026-11-25) instead of looking up the author's few (46).
    // A date filter too: "posted since <date>" (API tools polling ?from=<today>) otherwise walks
    // the state index across every published preprint, ~55k rows a count (2026-12-09 00:01, 19:11),
    // where the first-posted index reads only the days asked for.
    where.push(p.author || p.from || p.yearFrom ? '+p.state = ?' : 'p.state = ?')
    binds.push(state)
  }
  // A purged preprint has no title or authors left to list.
  if (state !== 'published' && !p.includePurged) where.push('p.purged_at IS NULL')
  if (p.subject?.length) {
    // A subject matches itself and everything under it (the taxonomy is three levels deep).
    where.push(`p.id IN (
      SELECT ps.preprint_id FROM preprint_subjects ps WHERE ps.subject_id IN (
        WITH RECURSIVE tree(id) AS (
          SELECT value FROM json_each(?)
          UNION SELECT s.id FROM subjects s JOIN tree ON s.parent_id = tree.id
        ) SELECT id FROM tree))`)
    binds.push(JSON.stringify(p.subject))
  }
  if (p.license?.length) {
    where.push('p.license_id IN (SELECT value FROM json_each(?))')
    binds.push(JSON.stringify(p.license))
  }
  if (p.yearFrom) {
    where.push('p.first_posted_at >= ?')
    binds.push(`${p.yearFrom}-01-01`)
  }
  if (p.yearTo) {
    where.push('p.first_posted_at < ?')
    binds.push(`${p.yearTo + 1}-01-01`)
  }
  if (p.from) {
    where.push('p.first_posted_at >= ?')
    binds.push(p.from)
  }
  if (p.to) {
    where.push("p.first_posted_at < date(?, '+1 day')")
    binds.push(p.to)
  }
  // `IS NOT` so that false also matches rows with no status at all.
  if (p.hasData != null) where.push(`p.data_status ${p.hasData ? '=' : 'IS NOT'} 'available'`)
  if (p.hasPrereg != null) {
    where.push(`p.prereg_status ${p.hasPrereg ? '=' : 'IS NOT'} 'available'`)
  }
  if (p.author) {
    const a = authorFilter(p.author)
    if ('orcid' in a) {
      where.push(
        `p.id IN (SELECT pa.preprint_id FROM preprint_authors pa
                  JOIN people pe ON pe.id = pa.person_id WHERE pe.orcid = ?)`,
      )
      binds.push(a.orcid)
    } else {
      where.push('p.id IN (SELECT preprint_id FROM preprint_authors WHERE person_id = ?)')
      binds.push(a.personId)
    }
  }
  if (p.language) {
    where.push('p.language = ?')
    binds.push(p.language)
  }
  return { from, where, binds, match }
}

const whereSql = (w: string[]) => (w.length ? `WHERE ${w.join(' AND ')}` : '')

/**
 * A sort as its keys, each an expression and a direction. The seq comes last in every one, so
 * equal keys (178 pairs of equal titles in 2026-11; 875 groups of equal scores for `memory`)
 * keep one order and pages don't depend on the plan.
 */
function orderKeys(sort: Sort, hasMatch: boolean): [string, 'ASC' | 'DESC'][] {
  switch (sort) {
    case 'relevance':
      return hasMatch
        ? [
            [`bm25(preprints_fts, ${BM25_WEIGHTS.join(', ')})`, 'ASC'],
            ['p.seq', 'ASC'],
          ]
        : [
            ['p.first_posted_at', 'DESC'],
            ['p.seq', 'DESC'],
          ]
    case 'oldest':
      return [
        ['p.first_posted_at', 'ASC'],
        ['p.seq', 'ASC'],
      ]
    case 'title':
      return [
        ['p.title COLLATE NOCASE', 'ASC'],
        ['p.seq', 'ASC'],
      ]
    default:
      return [
        ['p.version_posted_at', 'DESC'],
        ['p.seq', 'DESC'],
      ]
  }
}

function orderBy(sort: Sort, hasMatch: boolean): string {
  return orderKeys(sort, hasMatch)
    .map(([expr, dir]) => `${expr} ${dir}`)
    .join(', ')
}

/**
 * Past this offset a search's list is found in two steps (`listQuery`). The first page of a
 * relevance sort stays one: SQLite already builds full rows only for the rows that can make it.
 */
const TWO_STEP_OFFSET = 100

/**
 * The SQL for one page of results. With a full-text match, a sort by anything but relevance, or a
 * deep page, puts every match's full row (abstract and snippet included) through the sort or the
 * offset: `social` sorted by newest read 14k pages, at offset 9,980 59k. So it goes in two
 * steps, in one statement: the page's seqs and sort keys from the narrow index first, then the
 * full rows and snippets for those alone (1.8k and 2.1k pages; local copy, 2026-12-02). The
 * second step walks the match once and keeps the page's rows (`+f.rowid` stops SQLite from
 * looking each one up in the index instead, which re-expands a truncation like `con*` per row).
 * Relevance's first pages stay one step: SQLite already builds full rows only for the rows that
 * can make them.
 */
function listQuery(
  b: Built,
  sort: Sort,
  limit: number,
  offset: number,
  snippet: string,
): { sql: string; binds: unknown[] } {
  const where = whereSql(b.where)
  if (!b.match || (sort === 'relevance' && offset <= TWO_STEP_OFFSET)) {
    return {
      sql: `SELECT ${SUMMARY_COLUMNS}${snippet}
        FROM ${b.from} LEFT JOIN licenses l ON l.id = p.license_id
        ${where} ORDER BY ${orderBy(sort, !!b.match)} LIMIT ? OFFSET ?`,
      binds: [...b.binds, limit, offset],
    }
  }
  const keys = orderKeys(sort, true)
  // A title sort's key is the title itself, off the narrow index; the others are on it.
  const picked = keys.map(([expr], i) => `${expr} AS k${i}`).join(', ')
  const outerOrder = keys.map(([, dir], i) => `page.k${i} ${dir}`).join(', ')
  return {
    sql: `WITH page AS (
        SELECT p.seq AS seq, ${picked} FROM ${b.from} ${where}
        ORDER BY ${orderBy(sort, true)} LIMIT ? OFFSET ?
      )
      SELECT ${SUMMARY_COLUMNS}${snippet}
      FROM preprints_fts f CROSS JOIN page ON page.seq = +f.rowid
        CROSS JOIN preprints p ON p.seq = page.seq
        LEFT JOIN licenses l ON l.id = p.license_id
      WHERE preprints_fts MATCH ?
      ORDER BY ${outerOrder}`,
    binds: [...b.binds, limit, offset, b.match],
  }
}

interface PreprintRow {
  id: string
  title: string
  abstract: string | null
  snippet?: string | null
  state: PreprintState
  current_version: number
  publication_doi: string | null
  first_posted_at: string | null
  version_posted_at: string | null
  license_id: string | null
  license_name: string | null
  author_count: number
  tags: string
  data_status: string | null
  prereg_status: string | null
  language: string
  doi: string | null
}

const SUMMARY_COLUMNS = `p.id, p.title, p.abstract, p.state, p.current_version, p.publication_doi,
  p.first_posted_at, p.version_posted_at, p.license_id, l.short_name AS license_name,
  p.author_count, p.tags, p.data_status, p.prereg_status, p.language,
  (SELECT v.doi FROM preprint_versions v WHERE v.preprint_id = p.id AND v.version = p.current_version) AS doi`

/** Authors and subjects for a page of preprints, two queries total. */
async function hydrate(env: WorkerEnv, rows: PreprintRow[]): Promise<PreprintSummary[]> {
  if (!rows.length) return []
  const ids = JSON.stringify(rows.map((r) => r.id))
  const [authors, subjects] = await env.DB.batch<{
    preprint_id: string
    id: string
    name: string
    given_name: string | null
    family_name: string | null
    orcid: string | null
    orcid_verified: number
    affiliation: string | null
  }>([
    env.DB.prepare(
      `SELECT pa.preprint_id, pe.id, pe.name, pe.given_name, pe.family_name, pe.orcid,
         pe.orcid_verified, pe.affiliation
       FROM preprint_authors pa
       JOIN people pe ON pe.id = pa.person_id
       WHERE pa.preprint_id IN (SELECT value FROM json_each(?)) ORDER BY pa.preprint_id, pa.position`,
    ).bind(ids),
    env.DB.prepare(
      `SELECT ps.preprint_id, s.id, s.name, NULL AS given_name, NULL AS family_name, NULL AS orcid,
         0 AS orcid_verified, NULL AS affiliation
       FROM preprint_subjects ps
       JOIN subjects s ON s.id = ps.subject_id
       WHERE ps.preprint_id IN (SELECT value FROM json_each(?)) ORDER BY s.depth, s.name`,
    ).bind(ids),
  ])
  const byPreprint = <T>(list: { preprint_id: string }[], map: (r: never) => T) => {
    const m = new Map<string, T[]>()
    for (const r of list) {
      const arr = m.get(r.preprint_id) ?? []
      arr.push(map(r as never))
      m.set(r.preprint_id, arr)
    }
    return m
  }
  const a = byPreprint(
    authors!.results,
    (r: {
      id: string
      name: string
      given_name: string | null
      family_name: string | null
      orcid: string | null
      orcid_verified: number
      affiliation: string | null
    }) => ({
      id: r.id,
      name: r.name,
      givenName: r.given_name,
      familyName: r.family_name,
      orcid: r.orcid,
      orcidVerified: !!r.orcid_verified,
      affiliation: r.affiliation,
      affiliationRor: null,
    }),
  )
  const s = byPreprint(subjects!.results, (r: { id: string; name: string }) => ({
    id: r.id,
    name: r.name,
  }))
  return rows.map((r) => toSummary(r, a.get(r.id) ?? [], s.get(r.id) ?? []))
}

function toSummary(
  r: PreprintRow,
  authors: AuthorRef[],
  subjects: { id: string; name: string }[],
): PreprintSummary {
  return {
    id: r.id,
    title: displayTitle(r.title, r.state),
    abstract: r.abstract,
    snippet: markSnippet(r.snippet ?? null),
    state: r.state,
    version: r.current_version,
    doi: r.doi,
    publicationDoi: r.publication_doi,
    firstPostedAt: r.first_posted_at,
    versionPostedAt: r.version_posted_at,
    license: r.license_id ? { id: r.license_id, name: r.license_name ?? r.license_id } : null,
    authors,
    authorCount: r.author_count,
    subjects,
    tags: jsonList(r.tags),
    hasData: r.data_status === 'available',
    hasPrereg: r.prereg_status === 'available',
    language: r.language,
    url: `/preprint/${r.id}`,
  }
}

export async function search(
  env: WorkerEnv,
  p: SearchParams,
  limits: { subjectFacetMax?: number } = {},
): Promise<SearchResult> {
  const b = build(p)
  // 0: the total and facets only, without the list.
  const perPage = p.perPage === 0 ? 0 : Math.min(Math.max(p.perPage ?? 20, 1), 1000)
  const page = Math.max(p.page ?? 1, 1)
  const sort = p.sort ?? (b.match ? 'relevance' : 'newest')
  const snippet = b.match
    ? `, snippet(preprints_fts, 1, '${MARK_OPEN}', '${MARK_CLOSE}', '…', 40) AS snippet`
    : ''

  const list = listQuery(b, sort, perPage, (page - 1) * perPage, snippet)
  const countSql = `SELECT count(*) AS n FROM ${b.from} ${whereSql(b.where)}`

  // The whole published catalog is every page's starting point: its facets are stored.
  const whole = b.where.length === 1 && b.binds.length === 1 && b.binds[0] === 'published'
  // So are a large subject's on its own (refresh.ts): its page is the heaviest cold read.
  const subject = p.facets && !whole ? onlySubject(p) : null
  const storedSubject = subject
    ? await storedAggregate<{ total: number; facets: Facets }>(
        env.DB,
        `${SUBJECT_FACETS_PREFIX}${subject}`,
      )
    : null
  // Facets computed here already count the matches (`facetsAndTotal`): no second count.
  const counted = (!!p.facets && !whole) || !!storedSubject

  const statements = [
    ...(perPage ? [env.DB.prepare(list.sql).bind(...list.binds)] : []),
    ...(counted ? [] : [env.DB.prepare(countSql).bind(...b.binds)]),
  ]
  const out = statements.length
    ? ((await ftsErrors(() => env.DB.batch(statements))) as D1Result<unknown>[])
    : []
  const rows = perPage ? (out[0] as D1Result<PreprintRow>) : null
  const count = counted ? undefined : (out[perPage ? 1 : 0] as D1Result<{ n: number }>)

  const result: SearchResult = {
    total: count?.results[0]?.n ?? 0,
    page,
    perPage,
    results: rows ? await hydrate(env, rows.results) : [],
    interpreted: b.match,
  }
  if (storedSubject) {
    result.total = storedSubject.total
    result.facets = storedSubject.facets
  } else if (counted) {
    const f = await ftsErrors(() => facetsAndTotal(env, b, limits))
    result.total = f.total
    result.facets = f.facets
  } else if (p.facets) {
    result.facets = await aggregate(env.DB, 'facets', () => catalogFacets(env))
  }
  return result
}

/** What toFts lets through, FTS5 can still refuse (e.g. a column filter inside NEAR): a 400. */
async function ftsErrors<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    if (/fts5|MATCH/i.test(msg)) throw new HttpError(400, `The search could not be read: ${msg}`)
    throw err
  }
}

/** Facets over every published preprint, for the stored aggregate. */
export async function catalogFacets(env: WorkerEnv): Promise<Facets> {
  return (await facetsAndTotal(env, build({}), { allSubjects: true })).facets
}

/**
 * Above this many matches a search's facets leave out the subjects. Counting them joins every
 * match to its subjects, five or so each since OSF tagged every level: for `social` (35k
 * matches) 785k rows and 0.7 s of D1, the most of the search; for `memory` (5k) 75 ms
 * (production, 2026-11-25). The sidebar then lists every subject, without numbers.
 */
export const SUBJECT_FACET_MAX = 10_000

/**
 * A subject has its facets stored when at least this many published preprints carry it: eight
 * subjects in 2026-11, Social and Behavioral Sciences (49k) and the largest under it among them.
 */
export const STORED_SUBJECT_MIN = 5_000

/** Where each large subject's stored facets and total are kept, by subject id. */
export const SUBJECT_FACETS_PREFIX = 'subject_facets:'

/** The one subject a search filters by, when it filters by nothing else. */
export function onlySubject(p: SearchParams): string | null {
  const others =
    p.q ||
    p.license?.length ||
    p.yearFrom ||
    p.yearTo ||
    p.from ||
    p.to ||
    p.hasData != null ||
    p.hasPrereg != null ||
    p.author ||
    p.language ||
    (p.state && p.state !== 'published')
  return !others && p.subject?.length === 1 ? p.subject[0]! : null
}

/**
 * One subject's facets and total, for the stored aggregate (refresh.ts, one subject a cron run).
 * Social and Behavioral Sciences alone takes about 2.5 s of D1, and every data center computed
 * its own copy; stored, its page costs the list query only.
 */
export function subjectFacets(
  env: WorkerEnv,
  subjectId: string,
): Promise<{ total: number; facets: Facets }> {
  return facetsAndTotal(env, build({ subject: [subjectId] }), { allSubjects: true })
}

/** One group of the matches: a year, a license and the two flags, and how many share them. */
interface FacetGroup {
  year: number | null
  license: string | null
  hasData: number | null
  hasPrereg: number | null
  n: number
}

/**
 * The facets of a search, and how many preprints match it. One pass over the matches gives the
 * total, the years, the licenses and both flags: grouped by all four (a few hundred rows at
 * most) and summed here. As four scans they read 1.17M rows in 3.7 s of D1 for the largest
 * subject (production, 2026-11-25); as one, 305k in 0.9 s. Subjects need the join, so their own
 * query, after it and only for a narrow search (`SUBJECT_FACET_MAX`); `allSubjects` counts them
 * whatever the size, in the same round trip, for the stored aggregates.
 */
async function facetsAndTotal(
  env: WorkerEnv,
  b: Built,
  opts: { allSubjects?: boolean; subjectFacetMax?: number | undefined } = {},
): Promise<{ facets: Facets; total: number }> {
  const w = whereSql(b.where)
  const subjectSql = `SELECT s.id, s.name, s.parent_id AS parentId, count(*) AS count
       FROM ${b.from} JOIN preprint_subjects ps ON ps.preprint_id = p.id
       JOIN subjects s ON s.id = ps.subject_id ${w}
       GROUP BY s.id ORDER BY count DESC`
  const [grouped, licenseNames, allSubjects] = await env.DB.batch([
    env.DB.prepare(
      `SELECT CAST(substr(p.first_posted_at, 1, 4) AS INTEGER) AS year, p.license_id AS license,
         p.data_status = 'available' AS hasData, p.prereg_status = 'available' AS hasPrereg,
         count(*) AS n
       FROM ${b.from} ${w} GROUP BY 1, 2, 3, 4`,
    ).bind(...b.binds),
    env.DB.prepare('SELECT id, short_name AS name FROM licenses'),
    // The stored aggregates always count subjects, in the same round trip.
    ...(opts.allSubjects ? [env.DB.prepare(subjectSql).bind(...b.binds)] : []),
  ])
  const names = new Map(
    (licenseNames!.results as { id: string; name: string }[]).map((l) => [l.id, l.name]),
  )
  const years = new Map<number, number>()
  const licenses = new Map<string, number>()
  let total = 0
  let hasData = 0
  let hasPrereg = 0
  for (const g of grouped!.results as FacetGroup[]) {
    total += g.n
    if (g.year != null) years.set(g.year, (years.get(g.year) ?? 0) + g.n)
    // A license the catalog no longer lists has no name to show: left out, as before.
    if (g.license != null && names.has(g.license)) {
      licenses.set(g.license, (licenses.get(g.license) ?? 0) + g.n)
    }
    if (g.hasData === 1) hasData += g.n
    if (g.hasPrereg === 1) hasPrereg += g.n
  }
  // A search counts subjects only when it is narrow enough (`SUBJECT_FACET_MAX`), which the
  // grouped pass above has just told us.
  const counted = opts.allSubjects || total <= (opts.subjectFacetMax ?? SUBJECT_FACET_MAX)
  const subjects = opts.allSubjects
    ? allSubjects
    : counted
      ? await env.DB.prepare(subjectSql)
          .bind(...b.binds)
          .all()
      : null
  return {
    total,
    facets: {
      years: [...years].map(([year, count]) => ({ year, count })).sort((x, y) => x.year - y.year),
      subjects: (subjects?.results ?? []) as Facets['subjects'],
      ...(counted ? {} : { subjectsCounted: false }),
      licenses: [...licenses]
        .map(([id, count]) => ({ id, name: names.get(id)!, count }))
        .sort((x, y) => y.count - x.count || (x.id < y.id ? -1 : 1)),
      hasData,
      hasPrereg,
    },
  }
}

// --- Single records -------------------------------------------------------

/**
 * What a version says of itself (schema `preprint_versions`, `version_authors`,
 * `version_subjects`), never changed once public: its own authors, affiliations, license,
 * subjects, keywords, language and statements. The preprint row carries the latest version's,
 * for search and lists.
 */
export interface VersionMetadata {
  authors: AuthorRef[]
  authorCount: number
  license: { id: string; name: string } | null
  subjects: { id: string; name: string }[]
  tags: string[]
  language: string
  hasData: boolean
  hasPrereg: boolean
  hasCoi: boolean | null
  coiStatement: string | null
  dataStatus: string | null
  dataLinks: string[]
  preregStatus: string | null
  preregLinks: string[]
  materialsStatus: string | null
  materialsLinks: string[]
  /** Typed links to supplementary material. */
  supplementLinks: SupplementLink[]
}

export interface PreprintVersion {
  version: number
  title: string
  abstract: string | null
  /**
   * The version's own metadata. Null for a version imported from OSF before versions kept their
   * own (`HAS_OWN_RECORD`): the preprint's fields are all there is for it.
   */
  metadata: VersionMetadata | null
  /** Only once registered with Crossref in live mode: a test DOI never appears here. */
  doi: string | null
  /** Accepted here and its DOI on its way; false once registered, or if it was refused. */
  doiPending: boolean
  postedAt: string | null
  state: PreprintState
  withdrawnAt: string | null
  /**
   * A PDF is beside its version's page, `/preprint/<id>/v<n>.pdf`. Any other file is at
   * `/files/<hash>/<name>` for native versions, `/files/osf/<version>/<revision>/<name>` for our
   * copy of an imported one. Null for the few OSF files never copied: files are only ever served
   * from here, never from OSF.
   */
  fileUrl: string | null
  fileName: string | null
  contentType: string | null
  /** OSF's download link for an imported version, kept for provenance. */
  osfFileUrl: string | null
  /** The public reason on this version's tombstone. */
  withdrawalReason: string | null
  /**
   * Revisions of this version's file on OSF — how pre-2025 preprints kept earlier manuscripts.
   * Null while the file history is still being imported.
   */
  fileRevisions: number | null
  /**
   * A view of this version's file the browser shows itself: our PDF or text file. Null for Word
   * and Markdown, which the site converts from `fileUrl`, for files that can only be downloaded,
   * and when there is no file.
   */
  viewUrl: string | null
  /**
   * OSF file revisions as sub-versions (1.1, 1.2…), oldest first. Empty when the file was never
   * replaced. The last one is the version's current file.
   */
  subVersions: SubVersion[]
  /** Views and downloads of this version: OSF's (imported versions) plus this site's. */
  metrics: VersionMetrics
}

export interface SubVersion {
  label: string
  revision: number
  postedAt: string | null
  size: number | null
  fileUrl: string | null
  fileName: string | null
  contentType: string | null
  osfFileUrl: string | null
  viewUrl: string | null
}

/** Our copy of a revision; nothing when it wasn't copied (never OSF's link or viewer). */
export function fileLinks(
  copy: { file_name: string | null; content_type: string | null } | undefined,
  versionId: string | null,
  revision: number,
  /** Where the revision is served when it is a PDF. */
  pdfUrl: string,
): Pick<SubVersion, 'fileUrl' | 'fileName' | 'contentType' | 'viewUrl'> {
  if (copy && versionId) {
    const kind = documentKind(copy.content_type, copy.file_name)
    const own = kind === 'pdf' ? pdfUrl : osfCopyUrl(versionId, revision, copy.file_name)
    return {
      fileUrl: own,
      fileName: copy.file_name,
      contentType: copy.content_type,
      viewUrl: kind === 'pdf' || kind === 'text' ? own : null,
    }
  }
  return { fileUrl: null, fileName: null, contentType: null, viewUrl: null }
}

interface VersionMetaRow {
  id: string
  license_id: string | null
  license_name: string | null
  has_coi: number | null
  coi_statement: string | null
  data_status: string | null
  data_links: string
  prereg_status: string | null
  prereg_links: string
  materials_status: string | null
  materials_links: string
  supplement_links: string | null
  tags: string
  language: string
}

interface VersionAuthorRow {
  version_id: string
  person_id: string
  name: string
  given_name: string | null
  family_name: string | null
  orcid: string | null
  verified: number
  affiliation: string | null
  affiliation_ror: string | null
}

/**
 * Each version's metadata, by version id: three queries, whatever the count. A version without
 * its own (`HAS_OWN_RECORD`) is left out.
 */
export async function loadVersionMetadata(
  db: D1Database,
  versionIds: string[],
): Promise<Map<string, VersionMetadata>> {
  const out = new Map<string, VersionMetadata>()
  if (!versionIds.length) return out
  const ids = JSON.stringify([...new Set(versionIds)])
  // An ORCID iD counts as verified when the author's catalog person, or the account it is
  // claimed by, signed in with that very iD.
  const [versions, authors, subjects] = await db.batch([
    db
      .prepare(
        `SELECT v.id, v.license_id, l.short_name AS license_name, v.has_coi, v.coi_statement,
           v.data_status, v.data_links, v.prereg_status, v.prereg_links, v.materials_status,
           v.materials_links, v.supplement_links, v.tags, v.language
         FROM preprint_versions v LEFT JOIN licenses l ON l.id = v.license_id
         WHERE v.id IN (SELECT value FROM json_each(?)) AND ${HAS_OWN_RECORD('v')}`,
      )
      .bind(ids),
    db
      .prepare(
        `SELECT a.version_id, a.person_id, a.name, a.given_name, a.family_name, a.orcid,
           a.affiliation, a.affiliation_ror,
           (a.orcid_authenticated = 1
             OR EXISTS (SELECT 1 FROM people pe LEFT JOIN users u ON u.id = pe.user_id
                   WHERE pe.id = a.person_id
                     AND ((pe.orcid_verified = 1 AND pe.orcid = a.orcid)
                       OR (u.orcid_verified = 1 AND u.orcid = a.orcid)))) AS verified
         FROM version_authors a
         WHERE a.version_id IN (SELECT value FROM json_each(?))
         ORDER BY a.version_id, a.position`,
      )
      .bind(ids),
    db
      .prepare(
        `SELECT vs.version_id, s.id, s.name FROM version_subjects vs
         JOIN subjects s ON s.id = vs.subject_id
         WHERE vs.version_id IN (SELECT value FROM json_each(?)) ORDER BY s.depth, s.name`,
      )
      .bind(ids),
  ])
  const authorsOf = new Map<string, AuthorRef[]>()
  for (const a of authors!.results as VersionAuthorRow[]) {
    const list = authorsOf.get(a.version_id) ?? []
    list.push({
      id: a.person_id,
      name: a.name,
      givenName: a.given_name,
      familyName: a.family_name,
      orcid: a.orcid,
      orcidVerified: !!a.verified,
      affiliation: a.affiliation,
      affiliationRor: a.affiliation_ror,
    })
    authorsOf.set(a.version_id, list)
  }
  const subjectsOf = new Map<string, { id: string; name: string }[]>()
  for (const s of subjects!.results as { version_id: string; id: string; name: string }[]) {
    const list = subjectsOf.get(s.version_id) ?? []
    list.push({ id: s.id, name: s.name })
    subjectsOf.set(s.version_id, list)
  }
  for (const v of versions!.results as VersionMetaRow[]) {
    const list = authorsOf.get(v.id) ?? []
    out.set(v.id, {
      authors: list,
      authorCount: list.length,
      license: v.license_id ? { id: v.license_id, name: v.license_name ?? v.license_id } : null,
      subjects: subjectsOf.get(v.id) ?? [],
      tags: jsonList(v.tags),
      language: v.language,
      hasData: v.data_status === 'available',
      hasPrereg: v.prereg_status === 'available',
      hasCoi: v.has_coi == null ? null : !!v.has_coi,
      coiStatement: v.coi_statement,
      dataStatus: v.data_status,
      dataLinks: jsonList(v.data_links),
      preregStatus: v.prereg_status,
      preregLinks: jsonList(v.prereg_links),
      materialsStatus: v.materials_status,
      materialsLinks: jsonList(v.materials_links),
      supplementLinks: readSupplements(v.supplement_links),
    })
  }
  return out
}

export interface PreprintRecord extends PreprintSummary {
  modifiedAt: string | null
  withdrawnAt: string | null
  /** The public statement shown with a withdrawal. */
  withdrawalReason: string | null
  /**
   * False when the preprint was withdrawn with its files removed: the record keeps its metadata,
   * with no file links.
   */
  filesAvailable: boolean
  /** When an admin purged its content (files, abstract, authors). */
  purgedAt: string | null
  hasCoi: boolean | null
  coiStatement: string | null
  dataStatus: string | null
  dataLinks: string[]
  preregStatus: string | null
  preregLinks: string[]
  materialsStatus: string | null
  materialsLinks: string[]
  source: 'osf' | 'native'
  osfUrl: string | null
  /** Where the current version's file is read from. */
  fileUrl: string | null
  /** An embeddable view of the current version's file, when there is one. */
  viewUrl: string | null
  versions: PreprintVersion[]
  submitterId: string | null
  /**
   * The OSF project linked as supplements (data, materials, code). `status` is `public`,
   * `private` (OSF refuses it to us), `deleted`, or null when not yet checked.
   */
  supplements: { url: string; status: string | null } | null
  /** The current version's typed supplement links; each version has its own. */
  supplementLinks: SupplementLink[]
  /**
   * Views and downloads of the work, all versions: OSF's counts to `osf.capturedAt` plus this
   * site's (src/worker/usage.ts).
   */
  metrics: PreprintMetrics
  /**
   * The preprint's base DOI, which resolves to the latest version, once registered with Crossref
   * in live mode (dois/scheme.ts); null until then, and for most preprints from OSF.
   */
  baseDoi: string | null
  /** A base DOI on its way; false once registered, or if it was refused. */
  baseDoiPending: boolean
}

export async function getPreprint(env: WorkerEnv, id: string): Promise<PreprintRecord | null> {
  const row = await env.DB.prepare(
    `SELECT ${SUMMARY_COLUMNS}, p.modified_at, p.withdrawn_at, p.withdrawal_reason, p.removed_at,
       p.purged_at, p.has_coi,
       p.coi_statement, p.data_links, p.prereg_links, p.materials_status, p.materials_links,
       p.source, p.osf_url, p.osf_download_url, p.submitter_id, p.osf_node_id, p.osf_node_status,
       p.base_doi,
       EXISTS (SELECT 1 FROM version_dois d
               WHERE d.preprint_id = p.id AND d.kind = 'base' AND d.status = 'pending')
         AS base_doi_pending
     FROM preprints p LEFT JOIN licenses l ON l.id = p.license_id WHERE p.id = ?`,
  )
    .bind(id)
    .first<
      PreprintRow & {
        modified_at: string | null
        withdrawn_at: string | null
        withdrawal_reason: string | null
        removed_at: string | null
        purged_at: string | null
        has_coi: number | null
        coi_statement: string | null
        data_links: string
        prereg_links: string
        materials_status: string | null
        materials_links: string
        source: 'osf' | 'native'
        osf_url: string | null
        osf_download_url: string | null
        submitter_id: string | null
        osf_node_id: string | null
        osf_node_status: string | null
        base_doi: string | null
        base_doi_pending: number
      }
    >()
  if (!row) return null
  const [summary] = await hydrate(env, [row])
  // The versions, and the copies of their OSF files by primary key (`<version id>/<n>`). The
  // `+` keeps SQLite off the status index, which would read all ~100k done rows.
  const [versions, copies, osfMetrics, siteMetrics] = await env.DB.batch([
    env.DB.prepare(
      `SELECT v.version, v.title, v.abstract, v.doi, v.posted_at, v.state, v.withdrawn_at,
         v.file_hash, v.file_name, fl.mime_type, v.osf_id, v.osf_download_url, v.file_revisions,
         v.file_history, v.withdrawal_reason, v.id,
         EXISTS (SELECT 1 FROM version_dois d
                 WHERE d.version_id = v.id AND d.status = 'pending') AS doi_pending
       FROM preprint_versions v LEFT JOIN files fl ON fl.hash = v.file_hash
       WHERE v.preprint_id = ? ORDER BY v.version DESC`,
    ).bind(id),
    env.DB.prepare(
      `SELECT id, file_name, content_type FROM osf_files
       WHERE +status = 'done' AND id IN (
         SELECT v.osf_id || '/' || json_extract(r.value, '$.n')
         FROM preprint_versions v, json_each(v.file_history) r
         WHERE v.preprint_id = ? AND v.osf_id IS NOT NULL AND v.file_history IS NOT NULL)`,
    ).bind(id),
    ...metricsStatements(env.DB, id),
  ])
  const metrics = mergeMetrics(
    osfMetrics!.results as OsfMetricRow[],
    siteMetrics!.results as SiteMetricRow[],
  )
  const noMetrics = (): VersionMetrics => ({
    views: 0,
    downloads: 0,
    osf: null,
    site: { views: 0, downloads: 0, reads: 0 },
  })
  const copyById = new Map(
    (
      copies!.results as { id: string; file_name: string | null; content_type: string | null }[]
    ).map((f) => [f.id, f]),
  )
  const versionRows = versions!.results as {
    version: number
    title: string
    abstract: string | null
    doi: string | null
    posted_at: string | null
    state: PreprintState
    withdrawn_at: string | null
    file_hash: string | null
    file_name: string | null
    mime_type: string | null
    osf_id: string | null
    osf_download_url: string | null
    file_revisions: number | null
    file_history: string | null
    withdrawal_reason: string | null
    id: string
    doi_pending: number
  }[]
  const metadata = await loadVersionMetadata(
    env.DB,
    versionRows.map((v) => v.id),
  )
  const versionList: PreprintVersion[] = versionRows.map((v) => {
    const history = parseFileHistory(v.file_history)
    const revisions: SubVersion[] = history.map((r, i) => ({
      label: `${v.version}.${r.n}`,
      revision: r.n,
      postedAt: r.at,
      size: r.size,
      osfFileUrl: r.url,
      ...fileLinks(
        copyById.get(`${v.osf_id}/${r.n}`),
        v.osf_id,
        r.n,
        // The last revision is the version's own file.
        preprintPdfPath(id, v.version, i === history.length - 1 ? null : r.n),
      ),
    }))
    const base = {
      version: v.version,
      title: displayTitle(v.title, v.state),
      // An OSF version imported before versions kept their own has the current one's abstract
      // on the preprint only.
      abstract: v.abstract ?? (v.version === row.current_version ? row.abstract : null),
      metadata: metadata.get(v.id) ?? null,
      doi: v.doi,
      doiPending: !v.doi && !!v.doi_pending,
      postedAt: v.posted_at,
      state: v.state,
      withdrawnAt: v.withdrawn_at,
      withdrawalReason: v.withdrawal_reason,
      fileRevisions: v.file_revisions,
      subVersions: revisions.length > 1 ? revisions : [],
      metrics: metrics.byVersion.get(v.version) ?? noMetrics(),
    }
    if (v.file_hash) {
      const kind = documentKind(v.mime_type, v.file_name)
      const own =
        kind === 'pdf'
          ? preprintPdfPath(id, v.version)
          : ownFileUrl(v.file_hash, v.file_name ?? 'manuscript')
      return {
        ...base,
        fileUrl: own,
        fileName: v.file_name,
        contentType: v.mime_type,
        osfFileUrl: null,
        viewUrl: kind === 'pdf' || kind === 'text' ? own : null,
      }
    }
    const osfFileUrl = row.source === 'osf' ? (v.osf_download_url ?? row.osf_download_url) : null
    // The version's file is its last revision: our copy of it, or none.
    const last = revisions.at(-1)
    const copied = last && last.fileUrl != null
    return {
      ...base,
      fileUrl: copied ? last.fileUrl : null,
      fileName: copied ? last.fileName : v.file_name,
      contentType: copied ? last.contentType : null,
      osfFileUrl,
      viewUrl: last?.viewUrl ?? null,
    }
  })
  const current = versionList.find((v) => v.version === row.current_version)
  const rec: PreprintRecord = {
    ...summary!,
    modifiedAt: row.modified_at,
    withdrawnAt: row.withdrawn_at,
    withdrawalReason: row.withdrawal_reason,
    filesAvailable: row.removed_at == null,
    purgedAt: row.purged_at,
    hasCoi: row.has_coi == null ? null : !!row.has_coi,
    coiStatement: row.coi_statement,
    dataStatus: row.data_status,
    dataLinks: jsonList(row.data_links),
    preregStatus: row.prereg_status,
    preregLinks: jsonList(row.prereg_links),
    materialsStatus: row.materials_status,
    materialsLinks: jsonList(row.materials_links),
    source: row.source,
    osfUrl: row.osf_url,
    fileUrl: current?.fileUrl ?? null,
    viewUrl: current?.viewUrl ?? null,
    versions: versionList,
    submitterId: row.submitter_id,
    supplements: row.osf_node_id
      ? { url: `https://osf.io/${row.osf_node_id}/`, status: row.osf_node_status }
      : null,
    supplementLinks: current?.metadata?.supplementLinks ?? [],
    metrics: metrics.total,
    baseDoi: row.base_doi,
    baseDoiPending: !row.base_doi && !!row.base_doi_pending,
  }
  // The record is its latest version's: authors and affiliations as given for it.
  return current?.metadata ? { ...rec, ...current.metadata } : rec
}

/**
 * The record as of one version: its title, abstract, DOI, date, file and, when it has a
 * record of its own, its authors, license, subjects, keywords, language and statements.
 * The work's (first posted, journal article, base DOI, state, supplements) stay. Null when there
 * is no such version.
 */
export function recordAtVersion(rec: PreprintRecord, n: number): PreprintRecord | null {
  const v = rec.versions.find((x) => x.version === n)
  if (!v) return null
  if (v.version === rec.version) return rec
  return {
    ...rec,
    ...(v.metadata ?? {}),
    title: v.title || rec.title,
    abstract: v.abstract,
    version: v.version,
    doi: v.doi,
    versionPostedAt: v.postedAt,
    fileUrl: v.fileUrl,
    viewUrl: v.viewUrl,
    url: `/preprint/${rec.id}/v${v.version}`,
  }
}

const NO_FILE = { fileUrl: null, viewUrl: null, osfFileUrl: null }

/**
 * A record as the public sees it. Posted and withdrawn preprints are shown whole, files included:
 * withdrawal changes the metadata, not who can read the files. One withdrawn with its files
 * removed keeps its metadata and the public statement, with no file links (`withoutFiles`).
 */
export function publicRecord(rec: PreprintRecord): PreprintRecord {
  if (rec.purgedAt) return purgedRecord(rec)
  return rec.filesAvailable === false ? withoutFiles(rec) : rec
}

/**
 * A purged preprint: its content was cleared, and nothing its versions' submissions still hold
 * (authors, abstracts) is read back into the record.
 */
function purgedRecord(rec: PreprintRecord): PreprintRecord {
  const bare = withoutFiles(rec)
  return {
    ...bare,
    abstract: null,
    authors: [],
    authorCount: 0,
    versions: bare.versions.map((v) => ({ ...v, abstract: null, metadata: null })),
  }
}

/** A record with every file link taken out: the files were removed, for admins only. */
export function withoutFiles(rec: PreprintRecord): PreprintRecord {
  return {
    ...rec,
    ...NO_FILE,
    // Nor a link to the OSF page, where a file removed here may still be offered.
    osfUrl: null,
    versions: rec.versions.map((v) => ({
      ...v,
      ...NO_FILE,
      fileName: null,
      contentType: null,
      subVersions: [],
    })),
  }
}

export interface AuthorRecord {
  id: string
  name: string
  givenName: string | null
  familyName: string | null
  orcid: string | null
  orcidVerified: boolean
  affiliation: string | null
  /** Employment and education from the OSF profile, as OSF returns them. */
  employment: Record<string, unknown>[]
  education: Record<string, unknown>[]
  /** The OSF profile, for imported authors. */
  osfProfileUrl: string | null
  preprintCount: number
  coauthors: { id: string; name: string; count: number }[]
  subjects: { id: string; name: string; count: number }[]
}

export async function getAuthor(env: WorkerEnv, id: string): Promise<AuthorRecord | null> {
  const person = await env.DB.prepare(
    `SELECT id, name, given_name, family_name, orcid, orcid_verified, affiliation, profile
     FROM people WHERE id = ?`,
  )
    .bind(id)
    .first<{
      id: string
      name: string
      given_name: string | null
      family_name: string | null
      orcid: string | null
      orcid_verified: number
      affiliation: string | null
      profile: string | null
    }>()
  if (!person) return null
  let profile: { employment?: Record<string, unknown>[]; education?: Record<string, unknown>[] } =
    {}
  try {
    profile = person.profile ? JSON.parse(person.profile) : {}
  } catch {
    profile = {}
  }
  const [count, coauthors, subjects] = await env.DB.batch([
    env.DB.prepare(
      `SELECT count(*) AS n FROM preprint_authors pa JOIN preprints p ON p.id = pa.preprint_id
       WHERE pa.person_id = ? AND p.state = 'published'`,
    ).bind(id),
    env.DB.prepare(
      `SELECT pe.id, pe.name, count(*) AS count FROM preprint_authors me
       JOIN preprint_authors o ON o.preprint_id = me.preprint_id AND o.person_id != me.person_id
       JOIN people pe ON pe.id = o.person_id
       WHERE me.person_id = ? GROUP BY pe.id ORDER BY count DESC LIMIT 12`,
    ).bind(id),
    env.DB.prepare(
      `SELECT s.id, s.name, count(*) AS count FROM preprint_authors pa
       JOIN preprint_subjects ps ON ps.preprint_id = pa.preprint_id
       JOIN subjects s ON s.id = ps.subject_id
       WHERE pa.person_id = ? GROUP BY s.id ORDER BY count DESC LIMIT 8`,
    ).bind(id),
  ])
  return {
    id: person.id,
    name: person.name,
    givenName: person.given_name,
    familyName: person.family_name,
    orcid: person.orcid,
    orcidVerified: !!person.orcid_verified,
    affiliation: person.affiliation,
    employment: profile.employment ?? [],
    education: profile.education ?? [],
    osfProfileUrl: person.id.startsWith('osf:') ? `https://osf.io/${person.id.slice(4)}/` : null,
    preprintCount: (count!.results[0] as { n: number } | undefined)?.n ?? 0,
    coauthors: coauthors!.results as AuthorRecord['coauthors'],
    subjects: subjects!.results as AuthorRecord['subjects'],
  }
}

export interface SubjectNode {
  id: string
  name: string
  parentId: string | null
  depth: number
  position: number
  active: boolean
  /** Published preprints tagged with this subject or anything under it. */
  count: number
}

/** The whole taxonomy with rolled-up counts. Small (≈230 rows), cached by the caller. */
export async function subjectTree(env: WorkerEnv): Promise<SubjectNode[]> {
  const [subjects, counts] = await Promise.all([
    env.DB.prepare(
      `SELECT id, name, parent_id AS parentId, depth, position, active FROM subjects
       ORDER BY depth, position`,
    ).all<Omit<SubjectNode, 'count' | 'active'> & { active: number }>(),
    aggregate(env.DB, 'subject_counts', () => subjectCounts(env.DB)),
  ])
  const direct = new Map(counts.map((r) => [r.id, r.n]))
  const results = subjects.results.map((r) => ({ ...r, direct: direct.get(r.id) ?? 0 }))
  // OSF tags a preprint with every level of its subject path, so the direct count on a parent
  // already includes its children's papers; rolling up would double count.
  return results.map((r) => ({
    id: r.id,
    name: r.name,
    parentId: r.parentId,
    depth: r.depth,
    position: r.position,
    active: !!r.active,
    count: r.direct,
  }))
}

/** Published preprints per subject, for the stored aggregate. */
export async function subjectCounts(db: D1Database): Promise<{ id: string; n: number }[]> {
  const { results } = await db
    .prepare(
      `SELECT ps.subject_id AS id, count(*) AS n FROM preprint_subjects ps
       JOIN preprints p ON p.id = ps.preprint_id WHERE p.state = 'published'
       GROUP BY ps.subject_id`,
    )
    .all<{ id: string; n: number }>()
  return results
}

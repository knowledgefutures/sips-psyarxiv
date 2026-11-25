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
import { osfViewUrl, parseFileHistory } from '~/shared/osf-files'
import { displayTitle, REMOVED_TITLE } from '~/shared/withdrawal'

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
import { aggregate } from './aggregates'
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
  /**
   * `published` (default), `withdrawn`, or `all` (which leaves out removed preprints). `removed`
   * is for staff lists only; the public API refuses it.
   */
  state?: 'published' | 'withdrawn' | 'removed' | 'all' | undefined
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
   * and for an imported version without a record of its own, the current institution on the
   * person's OSF profile.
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
  subjects: { id: string; name: string; parentId: string | null; count: number }[]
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
  /** The FTS5 expression the query became, for the "how was this searched" note (Q8). */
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
 * https://orcid.org/), or a bare OSF user id. Braces copied from the docs' `{id}` are dropped
 * (beta feedback #129). An ORCID matches every catalog person carrying it.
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
    where.push('p.state = ?')
    binds.push(state)
  } else {
    // Removed preprints are out of every list, `all` included (#82).
    where.push("p.state != 'removed'")
  }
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

function orderBy(sort: Sort, hasMatch: boolean): string {
  switch (sort) {
    case 'relevance':
      return hasMatch
        ? `bm25(preprints_fts, ${BM25_WEIGHTS.join(', ')})`
        : 'p.first_posted_at DESC, p.seq DESC'
    case 'oldest':
      return 'p.first_posted_at ASC, p.seq ASC'
    case 'title':
      return 'p.title COLLATE NOCASE ASC'
    default:
      return 'p.version_posted_at DESC, p.seq DESC'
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
    tags: safeJson(r.tags),
    hasData: r.data_status === 'available',
    hasPrereg: r.prereg_status === 'available',
    language: r.language,
    url: `/preprint/${r.id}`,
  }
}

function safeJson(s: string | null): string[] {
  try {
    const v = JSON.parse(s ?? '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

export async function search(env: WorkerEnv, p: SearchParams): Promise<SearchResult> {
  const b = build(p)
  const perPage = Math.min(Math.max(p.perPage ?? 20, 1), 1000)
  const page = Math.max(p.page ?? 1, 1)
  const sort = p.sort ?? (b.match ? 'relevance' : 'newest')
  const snippet = b.match
    ? `, snippet(preprints_fts, 1, '${MARK_OPEN}', '${MARK_CLOSE}', '…', 40) AS snippet`
    : ''

  const listSql = `SELECT ${SUMMARY_COLUMNS}${snippet}
    FROM ${b.from} LEFT JOIN licenses l ON l.id = p.license_id
    ${whereSql(b.where)} ORDER BY ${orderBy(sort, !!b.match)} LIMIT ? OFFSET ?`
  const countSql = `SELECT count(*) AS n FROM ${b.from} ${whereSql(b.where)}`

  let list: D1Result<PreprintRow>
  let count: D1Result<{ n: number }>
  try {
    ;[list, count] = (await env.DB.batch([
      env.DB.prepare(listSql).bind(...b.binds, perPage, (page - 1) * perPage),
      env.DB.prepare(countSql).bind(...b.binds),
    ])) as [D1Result<PreprintRow>, D1Result<{ n: number }>]
  } catch (err) {
    // What toFts lets through, FTS5 can still refuse (e.g. a column filter inside NEAR).
    const msg = err instanceof Error ? err.message : String(err)
    if (/fts5|MATCH/i.test(msg)) throw new HttpError(400, `The search could not be read: ${msg}`)
    throw err
  }

  const result: SearchResult = {
    total: count.results[0]?.n ?? 0,
    page,
    perPage,
    results: await hydrate(env, list.results),
    interpreted: b.match,
  }
  if (p.facets) {
    // The whole published catalog is every page's starting point: its facets are stored.
    const whole = b.where.length === 1 && b.binds.length === 1 && b.binds[0] === 'published'
    result.facets = whole
      ? await aggregate(env.DB, 'facets', () => facets(env, b))
      : await facets(env, b)
  }
  return result
}

/** Facets over every published preprint, for the stored aggregate. */
export function catalogFacets(env: WorkerEnv): Promise<Facets> {
  return facets(env, build({}))
}

async function facets(env: WorkerEnv, b: Built): Promise<Facets> {
  const w = whereSql(b.where)
  const [years, subjects, licenses, flags] = await env.DB.batch([
    env.DB.prepare(
      `SELECT CAST(substr(p.first_posted_at, 1, 4) AS INTEGER) AS year, count(*) AS count
       FROM ${b.from} ${w} GROUP BY year HAVING year IS NOT NULL ORDER BY year`,
    ).bind(...b.binds),
    env.DB.prepare(
      `SELECT s.id, s.name, s.parent_id AS parentId, count(*) AS count
       FROM ${b.from} JOIN preprint_subjects ps ON ps.preprint_id = p.id
       JOIN subjects s ON s.id = ps.subject_id ${w}
       GROUP BY s.id ORDER BY count DESC`,
    ).bind(...b.binds),
    env.DB.prepare(
      `SELECT l.id, l.short_name AS name, count(*) AS count
       FROM ${b.from} JOIN licenses l ON l.id = p.license_id ${w}
       GROUP BY l.id ORDER BY count DESC`,
    ).bind(...b.binds),
    env.DB.prepare(
      `SELECT sum(p.data_status = 'available') AS hasData, sum(p.prereg_status = 'available') AS hasPrereg
       FROM ${b.from} ${w}`,
    ).bind(...b.binds),
  ])
  const f = (flags!.results[0] ?? {}) as { hasData: number | null; hasPrereg: number | null }
  return {
    years: years!.results as Facets['years'],
    subjects: subjects!.results as Facets['subjects'],
    licenses: licenses!.results as Facets['licenses'],
    hasData: f.hasData ?? 0,
    hasPrereg: f.hasPrereg ?? 0,
  }
}

// --- Single records -------------------------------------------------------

/**
 * What a version says of itself: the submission it came from (`preprint_versions.submission_id`),
 * which nothing changes after Accept. Each version keeps its own authors, affiliations, license,
 * subjects, keywords, language and statements; the preprint row carries the latest version's,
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
}

export interface PreprintVersion {
  version: number
  title: string
  abstract: string | null
  /**
   * The version's own metadata, from its submission. Null for a version imported from OSF
   * without a record of its own: the preprint's fields are all there is for it.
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
   * `/files/<hash>/<name>` for native versions; `/files/osf/<version>/<revision>/<name>` for
   * imported ones, our copy of the version's current file; OSF's link for the few not copied.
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
   * A view of this version's file the browser shows itself: our PDF or text file, or OSF's
   * viewer for a file not copied. Null for Word and Markdown, which the site converts from
   * `fileUrl`, and for files that can only be downloaded.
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

/** Our copy of a revision, or OSF's link and viewer when it wasn't copied. */
function fileLinks(
  copy: { file_name: string | null; content_type: string | null } | undefined,
  url: string | null,
  versionId: string | null,
  revision: number,
  mfr: string | undefined,
): Pick<SubVersion, 'fileUrl' | 'fileName' | 'contentType' | 'viewUrl'> {
  if (copy && versionId) {
    const own = osfCopyUrl(versionId, revision, copy.file_name)
    const kind = documentKind(copy.content_type, copy.file_name)
    return {
      fileUrl: own,
      fileName: copy.file_name,
      contentType: copy.content_type,
      viewUrl: kind === 'pdf' || kind === 'text' ? own : null,
    }
  }
  return {
    fileUrl: url,
    fileName: null,
    contentType: null,
    viewUrl: url ? osfViewUrl(url, mfr) : null,
  }
}

interface SubmissionMetaRow {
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
  tags: string
  language: string
}

interface SubmissionAuthorRow {
  submission_id: string
  id: string
  name: string
  given_name: string | null
  family_name: string | null
  orcid: string | null
  verified: number
  affiliation: string | null
  affiliation_ror: string | null
}

/**
 * Each submission's metadata, as its version shows it: three queries, whatever the count. Only
 * accepted submissions (the ones versions come from) are read.
 */
export async function loadVersionMetadata(
  db: D1Database,
  submissionIds: string[],
): Promise<Map<string, VersionMetadata>> {
  const out = new Map<string, VersionMetadata>()
  if (!submissionIds.length) return out
  const ids = JSON.stringify([...new Set(submissionIds)])
  // An ORCID counts as verified when the author's account, or their catalog person, signed in
  // with that very ORCID (as the DOI record has it, dois/input.ts).
  const [subs, authors, subjects] = await db.batch([
    db
      .prepare(
        `SELECT s.id, s.license_id, l.short_name AS license_name, s.has_coi, s.coi_statement,
           s.data_status, s.data_links, s.prereg_status, s.prereg_links, s.materials_status,
           s.materials_links, s.tags, s.language
         FROM submissions s LEFT JOIN licenses l ON l.id = s.license_id
         WHERE s.id IN (SELECT value FROM json_each(?)) AND s.state = 'accepted'`,
      )
      .bind(ids),
    db
      .prepare(
        `SELECT a.submission_id, coalesce(a.person_id, a.id) AS id, a.name, a.given_name,
           a.family_name, a.orcid, a.affiliation, a.affiliation_ror,
           (EXISTS (SELECT 1 FROM users u
                    WHERE u.id = a.user_id AND u.orcid_verified = 1 AND u.orcid = a.orcid)
            OR EXISTS (SELECT 1 FROM people pe
                    WHERE pe.id = a.person_id AND pe.orcid_verified = 1 AND pe.orcid = a.orcid))
             AS verified
         FROM submission_authors a
         WHERE a.submission_id IN (SELECT value FROM json_each(?))
         ORDER BY a.submission_id, a.position`,
      )
      .bind(ids),
    db
      .prepare(
        `SELECT ss.submission_id, s.id, s.name FROM submission_subjects ss
         JOIN subjects s ON s.id = ss.subject_id
         WHERE ss.submission_id IN (SELECT value FROM json_each(?)) ORDER BY s.depth, s.name`,
      )
      .bind(ids),
  ])
  const authorsOf = new Map<string, AuthorRef[]>()
  for (const a of authors!.results as SubmissionAuthorRow[]) {
    const list = authorsOf.get(a.submission_id) ?? []
    list.push({
      id: a.id,
      name: a.name,
      givenName: a.given_name,
      familyName: a.family_name,
      orcid: a.orcid,
      orcidVerified: !!a.verified,
      affiliation: a.affiliation,
      affiliationRor: a.affiliation_ror,
    })
    authorsOf.set(a.submission_id, list)
  }
  const subjectsOf = new Map<string, { id: string; name: string }[]>()
  for (const s of subjects!.results as { submission_id: string; id: string; name: string }[]) {
    const list = subjectsOf.get(s.submission_id) ?? []
    list.push({ id: s.id, name: s.name })
    subjectsOf.set(s.submission_id, list)
  }
  for (const s of subs!.results as SubmissionMetaRow[]) {
    const list = authorsOf.get(s.id) ?? []
    out.set(s.id, {
      authors: list,
      authorCount: list.length,
      license: s.license_id ? { id: s.license_id, name: s.license_name ?? s.license_id } : null,
      subjects: subjectsOf.get(s.id) ?? [],
      tags: safeJson(s.tags),
      language: s.language,
      hasData: s.data_status === 'available',
      hasPrereg: s.prereg_status === 'available',
      hasCoi: s.has_coi == null ? null : !!s.has_coi,
      coiStatement: s.coi_statement,
      dataStatus: s.data_status,
      dataLinks: safeJson(s.data_links),
      preregStatus: s.prereg_status,
      preregLinks: safeJson(s.prereg_links),
      materialsStatus: s.materials_status,
      materialsLinks: safeJson(s.materials_links),
    })
  }
  return out
}

export interface PreprintRecord extends PreprintSummary {
  modifiedAt: string | null
  withdrawnAt: string | null
  withdrawalReason: string | null
  /** A takedown (#82): when, and the public reason on its tombstone. */
  removedAt: string | null
  removalReason: string | null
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
       p.removal_reason, p.purged_at, p.has_coi,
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
        removal_reason: string | null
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
         v.file_history, v.withdrawal_reason, v.submission_id,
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
    submission_id: string | null
    doi_pending: number
  }[]
  const metadata = await loadVersionMetadata(
    env.DB,
    versionRows.map((v) => v.submission_id).filter((s): s is string => !!s),
  )
  const versionList: PreprintVersion[] = versionRows.map((v) => {
    const history = parseFileHistory(v.file_history)
    const revisions: SubVersion[] = history.map((r) => ({
      label: `${v.version}.${r.n}`,
      revision: r.n,
      postedAt: r.at,
      size: r.size,
      osfFileUrl: r.url,
      ...fileLinks(copyById.get(`${v.osf_id}/${r.n}`), r.url, v.osf_id, r.n, r.mfr),
    }))
    const base = {
      version: v.version,
      title: displayTitle(v.title, v.state),
      // OSF's import keeps the current version's abstract on the preprint only.
      abstract: v.abstract ?? (v.version === row.current_version ? row.abstract : null),
      metadata: (v.submission_id && metadata.get(v.submission_id)) || null,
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
      const own = ownFileUrl(v.file_hash, v.file_name ?? 'manuscript')
      const kind = documentKind(v.mime_type, v.file_name)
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
    // The version's file is its last revision: our copy of it when there is one.
    const last = revisions.at(-1)
    const copied = last && last.fileUrl?.startsWith('/files/')
    return {
      ...base,
      fileUrl: copied ? last.fileUrl : osfFileUrl,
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
    removedAt: row.removed_at,
    removalReason: row.removal_reason,
    purgedAt: row.purged_at,
    hasCoi: row.has_coi == null ? null : !!row.has_coi,
    coiStatement: row.coi_statement,
    dataStatus: row.data_status,
    dataLinks: safeJson(row.data_links),
    preregStatus: row.prereg_status,
    preregLinks: safeJson(row.prereg_links),
    materialsStatus: row.materials_status,
    materialsLinks: safeJson(row.materials_links),
    source: row.source,
    osfUrl: row.osf_url,
    fileUrl: current?.fileUrl ?? null,
    viewUrl: current && current.state !== 'removed' ? current.viewUrl : null,
    versions: versionList,
    submitterId: row.submitter_id,
    supplements: row.osf_node_id
      ? { url: `https://osf.io/${row.osf_node_id}/`, status: row.osf_node_status }
      : null,
    metrics: metrics.total,
    baseDoi: row.base_doi,
    baseDoiPending: !row.base_doi && !!row.base_doi_pending,
  }
  // The record is its latest version's: authors and affiliations as given for it.
  return current?.metadata ? { ...rec, ...current.metadata } : rec
}

/**
 * The record as of one version: its title, abstract, DOI, date, file and, when it has a
 * submission of its own, its authors, license, subjects, keywords, language and statements.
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
    viewUrl: v.state === 'removed' ? null : v.viewUrl,
    url: `/preprint/${rec.id}/v${v.version}`,
  }
}

const NO_FILE = { fileUrl: null, viewUrl: null, osfFileUrl: null }

/**
 * A record as the public sees it. Posted and withdrawn preprints are shown whole, files included:
 * withdrawal changes the metadata, not who can read the files. A removed one keeps only its
 * dates, DOIs and reason (`removedRecord`).
 */
export function publicRecord(rec: PreprintRecord): PreprintRecord {
  return rec.state === 'removed' ? removedRecord(rec) : rec
}

/**
 * A removed preprint as the public sees it: a tombstone with the dates, the public reason and the
 * DOIs, so citations still resolve somewhere. No title, authors, abstract or files: a takedown may
 * be over any of them (#82).
 */
export function removedRecord(rec: PreprintRecord): PreprintRecord {
  return {
    ...rec,
    title: REMOVED_TITLE,
    abstract: null,
    snippet: null,
    authors: [],
    authorCount: 0,
    subjects: [],
    tags: [],
    hasData: false,
    hasPrereg: false,
    publicationDoi: null,
    license: null,
    withdrawalReason: null,
    hasCoi: null,
    coiStatement: null,
    dataStatus: null,
    dataLinks: [],
    preregStatus: null,
    preregLinks: [],
    materialsStatus: null,
    materialsLinks: [],
    osfUrl: null,
    fileUrl: null,
    viewUrl: null,
    submitterId: null,
    supplements: null,
    versions: rec.versions.map((v) => ({
      ...v,
      ...NO_FILE,
      title: REMOVED_TITLE,
      abstract: null,
      metadata: null,
      fileName: null,
      contentType: null,
      withdrawalReason: null,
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

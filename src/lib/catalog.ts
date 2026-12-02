import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'

import { ApiError, apiGet } from '~/lib/api-client'
import { nameParts } from '~/shared/names'
/**
 * The catalog as the SPA reads it: types mirroring src/worker/catalog/search.ts and React Query
 * hooks over the public API (`/api/v1`). The site uses the same endpoints a script would.
 */
import type { SupplementLink } from '~/shared/supplements'

export interface AuthorRef {
  id: string
  name: string
  /** Null where only the full name is known (many imported authors). */
  givenName?: string | null
  familyName?: string | null
  orcid: string | null
  /** OSF verified the ORCID (the person signed in with it). */
  orcidVerified: boolean
  /**
   * In a version's record, as the authors gave it for that version; in lists, and for a version
   * imported from OSF, the institution on the OSF profile.
   */
  affiliation: string | null
  /** The affiliation's ROR id, when given for the version. Absent in older records. */
  affiliationRor?: string | null
}

export interface PreprintSummary {
  id: string
  title: string
  abstract: string | null
  snippet: string | null
  state: 'published' | 'withdrawn'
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
  /** False when the search was too broad to count by subject: `subjects` is then empty. */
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
  interpreted: string | null
  links?: { next: string | null; prev: string | null }
}

/** What a version says of itself, never changed once public (src/worker/catalog/search.ts). */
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
  /** Typed links to supplementary material (#159). Absent in older records. */
  supplementLinks?: SupplementLink[]
}

export interface PreprintVersion {
  version: number
  title: string
  /** Absent in older cached records. */
  abstract?: string | null
  /**
   * The version's own metadata; null for a version imported from OSF without a record of its
   * own, which shows the preprint's. Absent in older cached records.
   */
  metadata?: VersionMetadata | null
  /** Only once registered with Crossref in live mode. */
  doi: string | null
  /** Accepted here, its DOI on its way (`/api/dois/:id` has the rest). Absent in older cached records. */
  doiPending?: boolean
  postedAt: string | null
  state: 'published' | 'withdrawn'
  withdrawnAt: string | null
  /** Our copy (`/files/…`); OSF's link only for the few imported files not copied. */
  fileUrl: string | null
  fileName: string | null
  /** Absent in older cached records. */
  contentType?: string | null
  /** OSF's download link for an imported version, for provenance. */
  osfFileUrl?: string | null
  /** The public reason on this version's tombstone. */
  withdrawalReason: string | null
  /** Revisions of this version's file on OSF; null while the file history is importing. */
  fileRevisions: number | null
  /**
   * A view the browser shows itself (our PDF or text file, or OSF's viewer for a file not
   * copied); null for Word and Markdown, converted from `fileUrl`. Absent in older records.
   */
  viewUrl?: string | null
  /** OSF file revisions as sub-versions (1.1, 1.2…), oldest first; empty if never replaced. */
  subVersions?: SubVersion[]
  /** This version's views and downloads, OSF's plus this site's. Absent in older records. */
  metrics?: VersionMetrics
}

export interface UsageCounts {
  views: number
  downloads: number
}

/**
 * Views and downloads: OSF's counts (imported versions, to the last snapshot) plus this
 * site's. `downloads` includes the site's in-page reads (`site.reads`).
 */
export interface VersionMetrics extends UsageCounts {
  osf: UsageCounts | null
  site: { views: number; downloads: number; reads: number }
}

export interface PreprintMetrics extends UsageCounts {
  osf: (UsageCounts & { capturedAt: string }) | null
  site: { views: number; downloads: number; reads: number }
}

export interface SubVersion {
  label: string
  revision: number
  postedAt: string | null
  size: number | null
  fileUrl: string | null
  fileName?: string | null
  contentType?: string | null
  osfFileUrl?: string | null
  viewUrl: string | null
}

/** The OSF project linked as supplements. */
export interface Supplements {
  url: string
  status: 'public' | 'private' | 'deleted' | null
}

export interface PreprintRecord extends PreprintSummary {
  modifiedAt: string | null
  withdrawnAt: string | null
  withdrawalReason: string | null
  /**
   * False when it was withdrawn with its files removed: the page keeps its metadata and banner,
   * without the download or reader. Absent in older cached records.
   */
  filesAvailable?: boolean
  /** When an admin purged its content (files, abstract, authors). */
  purgedAt?: string | null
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
  fileUrl: string | null
  viewUrl?: string | null
  versions: PreprintVersion[]
  submitterId: string | null
  supplements: Supplements | null
  /** The version's typed supplement links (#159). Absent in older records. */
  supplementLinks?: SupplementLink[]
  /** Views and downloads of the work, all versions. Absent in older records. */
  metrics?: PreprintMetrics
  /**
   * The preprint's DOI for all versions, resolving to the latest, once registered in live mode.
   * Absent in older records.
   */
  baseDoi?: string | null
  /** The base DOI on its way (`/api/dois/:id` has the rest). Absent in older records. */
  baseDoiPending?: boolean
}

/** An entry in an OSF profile's employment or education history, as OSF returns it. */
export interface ProfileEntry {
  institution?: string
  department?: string
  title?: string
  degree?: string
  startYear?: number | string | null
  startMonth?: number | string | null
  endYear?: number | string | null
  endMonth?: number | string | null
  ongoing?: boolean
}

export interface AuthorRecord {
  id: string
  name: string
  orcid: string | null
  orcidVerified: boolean
  affiliation: string | null
  employment: ProfileEntry[]
  education: ProfileEntry[]
  osfProfileUrl: string | null
  preprintCount: number
  coauthors: { id: string; name: string; count: number }[]
  subjects: { id: string; name: string; count: number }[]
}

export interface SubjectNode {
  id: string
  name: string
  parentId: string | null
  depth: number
  position: number
  active: boolean
  count: number
}

export interface Stats {
  totals: {
    published: number
    withdrawn: number
    withData: number
    withPrereg: number
    /** Preprints first posted in the last 12 months, as of the last stats refresh. */
    pastYear: number
    withPublicationDoi: number
    authors: number
    firstPosted: string | null
    lastPosted: string | null
  }
  byYear: { year: number; count: number }[]
  monthly: { month: string; count: number }[]
  topSubjects: { id: string; name: string; count: number }[]
  licenses: { id: string; name: string; count: number }[]
  /** Views and downloads. Absent in stats computed before they were counted. */
  usage?: UsageStats
}

export interface UsageStats extends UsageCounts {
  osf: {
    versions: number
    views: number
    downloads: number
    capturedAt: string | null
    importedVersions: number
    countedVersions: number
  } | null
  site: { views: number; downloads: number; reads: number; since: string | null }
  monthly: { month: string; views: number; downloads: number }[]
  mostDownloaded: {
    id: string
    title: string
    firstPostedAt: string | null
    views: number
    downloads: number
  }[]
}

export interface DumpFile {
  name: string
  year: number
  size: number
  records: number
  builtAt: string
  url: string
}

export interface BlogPost {
  title: string
  slug: string
  date: string
  modified: string | null
  authorName: string | null
  html: string
  excerpt: string | null
  link: string
  tags: string[]
}

/** A post's tags without WordPress's "Uncategorized", which every post carries. */
export const postTags = (p: BlogPost) => p.tags.filter((t) => t.toLowerCase() !== 'uncategorized')

// --- Search state <-> URL ---------------------------------------------------

/** The search parameters the site keeps in its URL, same names as the API's. */
export const SEARCH_KEYS = [
  'q',
  'subject',
  'license',
  'year_from',
  'year_to',
  'from',
  'to',
  'has_data',
  'has_prereg',
  'author',
  'language',
  'state',
  'sort',
  'page',
  'per_page',
] as const

/** Copy the API-relevant params out of the page's query string. */
export function apiQuery(params: URLSearchParams, extra: Record<string, string> = {}): string {
  const out = new URLSearchParams()
  for (const k of SEARCH_KEYS) {
    for (const v of params.getAll(k)) if (v) out.append(k, v)
  }
  for (const [k, v] of Object.entries(extra)) out.set(k, v)
  return out.toString()
}

// --- Hooks ------------------------------------------------------------------

export function useSearch(query: string) {
  return useQuery<SearchResult, ApiError>({
    queryKey: ['search', query],
    queryFn: () => apiGet<SearchResult>(`/api/v1/preprints?${query}`),
    placeholderData: keepPreviousData,
    retry: (n, err) => err.statusCode !== 400 && n < 1,
  })
}

export function useFacets(query: string) {
  return useQuery<Facets, ApiError>({
    queryKey: ['facets', query],
    queryFn: async () => {
      const r = await apiGet<SearchResult>(`/api/v1/preprints?${query}`)
      return r.facets!
    },
    placeholderData: keepPreviousData,
    retry: (n, err) => err.statusCode !== 400 && n < 1,
    staleTime: 5 * 60_000,
  })
}

const preprintQuery = (id: string) => ({
  queryKey: ['preprint', id],
  queryFn: () => apiGet<PreprintRecord>(`/api/v1/preprints/${encodeURIComponent(id)}`),
  // A record changes rarely; the edge serves it five minutes fresh anyway.
  staleTime: 5 * 60_000,
})

export function usePreprint(id: string) {
  return useQuery<PreprintRecord, ApiError>({
    ...preprintQuery(id),
    retry: (n, err) => err.statusCode !== 404 && n < 1,
  })
}

/**
 * Start fetching a preprint when the pointer rests on (or focus reaches) a link to it, so the
 * page is usually ready by the time the click lands.
 */
export function usePrefetchPreprint() {
  const qc = useQueryClient()
  return (id: string) => void qc.prefetchQuery(preprintQuery(id))
}

export function useAuthor(id: string) {
  return useQuery<AuthorRecord, ApiError>({
    queryKey: ['author', id],
    queryFn: () => apiGet<AuthorRecord>(`/api/v1/authors/${encodeURIComponent(id)}`),
    retry: (n, err) => err.statusCode !== 404 && n < 1,
  })
}

export function useSubjects() {
  return useQuery<SubjectNode[]>({
    queryKey: ['subjects'],
    queryFn: async () => (await apiGet<{ subjects: SubjectNode[] }>('/api/v1/subjects')).subjects,
    staleTime: 10 * 60_000,
  })
}

export function useStats() {
  return useQuery<Stats>({
    queryKey: ['stats'],
    queryFn: () => apiGet<Stats>('/api/v1/stats'),
    staleTime: 10 * 60_000,
  })
}

export function useDumps() {
  return useQuery<DumpFile[]>({
    queryKey: ['dumps'],
    queryFn: async () => (await apiGet<{ dumps: DumpFile[] }>('/api/v1/dumps')).dumps,
  })
}

export function useBlog() {
  return useQuery<BlogPost[]>({
    queryKey: ['blog'],
    queryFn: async () => {
      const res = await fetch('/data/blog.json')
      if (!res.ok) throw new Error('The blog could not be loaded')
      const posts = (await res.json()) as BlogPost[]
      return [...posts].sort((a, b) => b.date.localeCompare(a.date))
    },
    staleTime: Infinity,
  })
}

// --- Formatting -------------------------------------------------------------

export const formatNumber = (n: number | null | undefined) =>
  n == null ? '–' : n.toLocaleString('en-US')

export function stripHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  return (doc.body.textContent ?? '').replace(/\s+/g, ' ').trim()
}

export const doiUrl = (doi: string) => `https://doi.org/${doi}`

/** "Smith, J., Lee, K., & Park, S." — APA-ish author list for the cite box. */
export function apaAuthors(authors: AuthorRef[]): string {
  const fmt = (a: AuthorRef) => {
    const { givenName, familyName } = nameParts(a)
    if (!givenName) return familyName
    return `${familyName}, ${givenName
      .split(/\s+/)
      .map((p) => `${p[0]}.`)
      .join(' ')}`
  }
  const list = authors.map(fmt)
  if (list.length <= 1) return list[0] ?? ''
  if (list.length > 20) return `${list.slice(0, 19).join(', ')}, … ${list[list.length - 1]}`
  return `${list.slice(0, -1).join(', ')}, & ${list[list.length - 1]}`
}

export const formatBytes = (n: number) =>
  n > 1e9
    ? `${(n / 1e9).toFixed(1)} GB`
    : n > 1e6
      ? `${(n / 1e6).toFixed(1)} MB`
      : `${Math.max(1, Math.round(n / 1e3))} KB`

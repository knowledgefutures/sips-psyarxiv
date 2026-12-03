/**
 * Search and browse. Built for systematic reviewers: Boolean
 * and field syntax, a readout of how the query was read, facets, exports of the result set,
 * and the API URL for the same search. Every setting lives in the URL, so a search is a link.
 *
 * Results and facets are separate requests: facets over a broad query take longer, and the
 * results should not wait for them.
 */
import {
  Check,
  Copy,
  Download,
  HelpCircle,
  Search as SearchIcon,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'

import { Pagination } from '~/components/public/bits'
import { FacetSidebar } from '~/components/public/Facets'
import { PreprintCard, PreprintListSkeleton } from '~/components/public/PreprintCard'
import { SEARCH_IN, scopeQuery, type SearchIn } from '~/components/public/searchQuery'
import { Notice, Page } from '~/components/ui'
import { apiQuery, formatNumber, useFacets, useSearch, useSubjects } from '~/lib/catalog'
import { useDocumentTitle } from '~/lib/title'

const SORT_LABELS: Record<string, string> = {
  relevance: 'Relevance',
  newest: 'Newest version',
  oldest: 'Oldest first posted',
  title: 'Title A–Z',
}

const EXAMPLES = [
  '"working memory" AND child*',
  'title:replication AND (priming OR "ego depletion")',
  'author:"Simine Vazire"',
  'anxiety -depression',
]

function useScopedParams(params: URLSearchParams): URLSearchParams {
  return useMemo(() => {
    const p = new URLSearchParams(params)
    const field = (p.get('in') ?? 'all') as SearchIn
    const q = p.get('q')
    if (q) p.set('q', scopeQuery(q, field))
    p.delete('in')
    return p
  }, [params])
}

function ExportMenu({ query, total }: { query: URLSearchParams; total: number }) {
  const [copied, setCopied] = useState(false)
  const ref = useRef<HTMLDetailsElement>(null)
  const link = (format: string) =>
    `/api/v1/preprints?${apiQuery(query, { format, per_page: '1000', page: '1' })}`
  const apiUrl = `${window.location.origin}/api/v1/preprints?${apiQuery(query)}`
  const formats: [string, string, string][] = [
    ['ris', 'RIS', 'EndNote, Zotero, Covidence, Rayyan'],
    ['bibtex', 'BibTeX', 'LaTeX, JabRef'],
    ['csv', 'CSV', 'Excel, R, SPSS'],
    ['jsonl', 'JSON Lines', 'Scripts'],
  ]
  return (
    <details ref={ref} className="relative">
      <summary className="btn btn-secondary btn-sm cursor-pointer list-none">
        <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export
      </summary>
      <div className="card absolute right-0 z-30 mt-2 w-72 p-2 text-sm shadow-lg">
        <p className="text-muted px-2 pt-1 pb-2 text-xs">
          {total > 1000
            ? `Exports the first 1,000 of ${formatNumber(total)} results, in the current order. For the full result set, use the API or the bulk files.`
            : `Exports all ${formatNumber(total)} results.`}
        </p>
        {formats.map(([f, label, hint]) => (
          <a
            key={f}
            href={link(f)}
            download
            className="text-ink hover:bg-brand-50 flex items-baseline justify-between gap-2 rounded px-2 py-1.5 no-underline"
          >
            <span className="font-medium">{label}</span>
            <span className="text-muted text-xs">{hint}</span>
          </a>
        ))}
        <div className="border-line my-1 border-t" />
        <button
          type="button"
          className="hover:bg-brand-50 flex w-full items-center gap-2 rounded px-2 py-1.5 text-left"
          onClick={async () => {
            await navigator.clipboard.writeText(apiUrl)
            setCopied(true)
            setTimeout(() => setCopied(false), 2000)
          }}
        >
          {copied ? (
            <Check className="h-3.5 w-3.5 text-emerald-700" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}
          <span>{copied ? 'API URL copied' : 'Copy API URL for this search'}</span>
        </button>
        <Link to="/api" className="btn-link px-2 py-1 text-xs">
          About the API
        </Link>
      </div>
    </details>
  )
}

const NO_FACETS = { years: [], subjects: [], licenses: [], hasData: 0, hasPrereg: 0 }

export default function SearchPage() {
  const [params, setParams] = useSearchParams()
  const scoped = useScopedParams(params)
  const [draft, setDraft] = useState(params.get('q') ?? '')
  const [field, setField] = useState<SearchIn>((params.get('in') as SearchIn) ?? 'all')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const q = params.get('q')?.trim()
  useDocumentTitle(q ? `Search: ${q}` : 'Search')

  // Back/forward or a link changes the URL: the box follows it (React's "adjust state when a
  // prop changes" pattern, during render rather than in an effect).
  const urlKey = `${params.get('q') ?? ''}\u0000${params.get('in') ?? ''}`
  const [seenKey, setSeenKey] = useState(urlKey)
  if (urlKey !== seenKey) {
    setSeenKey(urlKey)
    setDraft(params.get('q') ?? '')
    setField((params.get('in') as SearchIn) ?? 'all')
  }

  const page = Number(params.get('page') ?? 1) || 1
  const perPage = Number(params.get('per_page') ?? 20) || 20
  const resultQuery = apiQuery(scoped)
  const facetQuery = apiQuery(scoped, { per_page: '0', page: '1', facets: '1', sort: 'newest' })
  const results = useSearch(resultQuery)
  const facets = useFacets(facetQuery)
  const subjects = useSubjects()

  // One change to the address for all of `changes`: two in a row would each start from the
  // same address, and the second would undo the first.
  const setMany = (changes: Record<string, string[] | string | null>) => {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(changes)) {
      next.delete(key)
      if (Array.isArray(value)) value.forEach((v) => next.append(key, v))
      else if (value) next.set(key, value)
    }
    if (!('page' in changes)) next.delete('page')
    setParams(next)
  }
  const set = (key: string, value: string[] | string | null) => setMany({ [key]: value })

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const next = new URLSearchParams(params)
    if (draft.trim()) next.set('q', draft.trim())
    else next.delete('q')
    if (field !== 'all') next.set('in', field)
    else next.delete('in')
    next.delete('page')
    if (!draft.trim()) next.delete('sort')
    setParams(next)
  }

  const subjectName = (id: string) => subjects.data?.find((s) => s.id === id)?.name ?? id
  const chips: { label: string; clear: () => void }[] = []
  for (const s of params.getAll('subject').flatMap((x) => x.split(',')))
    chips.push({
      label: subjectName(s),
      clear: () =>
        set(
          'subject',
          params.getAll('subject').filter((x) => x !== s),
        ),
    })
  for (const l of params.getAll('license').flatMap((x) => x.split(',')))
    chips.push({
      label: facets.data?.licenses.find((x) => x.id === l)?.name ?? 'License',
      clear: () =>
        set(
          'license',
          params.getAll('license').filter((x) => x !== l),
        ),
    })
  const yf = params.get('year_from')
  const yt = params.get('year_to')
  if (yf || yt)
    chips.push({
      label: yf === yt ? `First posted ${yf}` : `First posted ${yf ?? '…'}–${yt ?? '…'}`,
      clear: () => {
        const next = new URLSearchParams(params)
        next.delete('year_from')
        next.delete('year_to')
        next.delete('page')
        setParams(next)
      },
    })
  const no = (v: string) => ['0', 'false', 'no'].includes(v.toLowerCase())
  const hasData = params.get('has_data')
  if (hasData)
    chips.push({
      label: no(hasData) ? 'No open data' : 'Has open data',
      clear: () => set('has_data', null),
    })
  const hasPrereg = params.get('has_prereg')
  if (hasPrereg)
    chips.push({
      label: no(hasPrereg) ? 'Not preregistered' : 'Preregistered',
      clear: () => set('has_prereg', null),
    })
  if (params.get('state') === 'all')
    chips.push({ label: 'Including withdrawn', clear: () => set('state', null) })

  const err = results.error
  const data = results.data
  const sort = params.get('sort') ?? (params.get('q') ? 'relevance' : 'newest')

  return (
    <Page>
      <h1 className="sr-only">Search preprints</h1>
      <form role="search" onSubmit={submit} className="card p-3 sm:p-4">
        <div className="flex flex-col gap-2 sm:flex-row">
          <label className="sr-only" htmlFor="search-in">
            Search in
          </label>
          <select
            id="search-in"
            value={field}
            onChange={(e) => setField(e.target.value as SearchIn)}
            className="input sm:w-40"
          >
            {SEARCH_IN.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <div className="relative flex-1">
            <SearchIcon
              className="text-muted pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2"
              aria-hidden="true"
            />
            <label htmlFor="q" className="sr-only">
              Search query
            </label>
            <input
              id="q"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              className="input pl-9 font-mono text-[0.95rem]"
              autoComplete="off"
              spellCheck={false}
            />
          </div>
          <button type="submit" className="btn btn-primary">
            Search
          </button>
        </div>
        <div className="text-muted mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <Link
            to="/help/search"
            className="text-brand-600 inline-flex items-center gap-1 font-medium hover:underline"
          >
            <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" /> Search syntax
          </Link>
          <span>
            AND · OR · NOT · "exact phrase" · truncat* · title: abstract: author: tag: subject:
          </span>
        </div>
        {!params.get('q') ? (
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-muted">Examples:</span>
            {EXAMPLES.map((ex) => (
              <button
                key={ex}
                type="button"
                onClick={() => {
                  const next = new URLSearchParams(params)
                  next.set('q', ex)
                  next.delete('in')
                  next.delete('page')
                  setParams(next)
                }}
                className="border-line bg-paper text-ink-soft hover:border-brand-300 hover:text-ink rounded-full border px-2 py-0.5 font-mono"
              >
                {ex}
              </button>
            ))}
          </div>
        ) : null}
      </form>

      {err ? (
        <Notice
          tone="error"
          // Only a refused query (400) is the reader's to fix; anything else is ours.
          title={
            err.statusCode === 400
              ? 'This search could not be read.'
              : 'Search is not answering right now.'
          }
          className="mt-4"
          action={
            err.statusCode === 400 ? (
              <Link to="/help/search" className="btn btn-secondary btn-sm">
                See the syntax
              </Link>
            ) : undefined
          }
        >
          {err.statusCode === 400 ? err.message : 'Please try again in a moment.'}
        </Notice>
      ) : null}

      <div className="mt-6 grid gap-8 lg:grid-cols-[17rem_1fr]">
        <aside aria-label="Filters" className="lg:block">
          <button
            type="button"
            className="btn btn-secondary btn-sm mb-3 w-full lg:hidden"
            aria-expanded={filtersOpen}
            onClick={() => setFiltersOpen((o) => !o)}
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />{' '}
            {filtersOpen ? 'Hide filters' : 'Filters'}
          </button>
          <div className={`${filtersOpen ? 'block' : 'hidden'} lg:block`}>
            <FacetSidebar
              // A query the engine can't read has no counts: show empty groups, not skeletons.
              facets={facets.data ?? (facets.error ? NO_FACETS : undefined)}
              loading={facets.isFetching}
              params={params}
              set={set}
              setMany={setMany}
            />
          </div>
        </aside>

        <section aria-labelledby="results-heading" aria-busy={results.isFetching}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h2
              id="results-heading"
              className="font-sans text-base font-semibold"
              aria-live="polite"
            >
              {data
                ? `${formatNumber(data.total)} ${data.total === 1 ? 'preprint' : 'preprints'}`
                : err
                  ? 'No results'
                  : 'Searching…'}
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-muted flex items-center gap-1.5 text-sm">
                Sort
                <select
                  value={sort}
                  onChange={(e) => set('sort', e.target.value)}
                  className="input w-auto py-1 text-sm"
                >
                  {Object.entries(SORT_LABELS)
                    .filter(([k]) => k !== 'relevance' || params.get('q'))
                    .map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                </select>
              </label>
              <label className="text-muted flex items-center gap-1.5 text-sm">
                Show
                <select
                  value={perPage}
                  onChange={(e) => set('per_page', e.target.value)}
                  className="input w-auto py-1 text-sm"
                >
                  {[20, 50, 100].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
              {data ? <ExportMenu query={scoped} total={data.total} /> : null}
            </div>
          </div>

          {data?.interpreted ? (
            <p className="text-muted mb-3 text-xs">
              Searched as{' '}
              <code className="bg-brand-50 text-ink-soft rounded px-1 py-0.5 font-mono">
                {data.interpreted}
              </code>
              {sort === 'relevance'
                ? ' · ranked by relevance (title and authors weigh most)'
                : null}
            </p>
          ) : null}

          {chips.length ? (
            <div className="mb-4 flex flex-wrap gap-2">
              {chips.map((c) => (
                <button
                  key={c.label}
                  type="button"
                  onClick={c.clear}
                  className="badge border-brand-200 bg-brand-50 text-brand-700 hover:border-brand-400"
                  aria-label={`Remove filter: ${c.label}`}
                >
                  {c.label} <X className="h-3 w-3" aria-hidden="true" />
                </button>
              ))}
              <button
                type="button"
                className="btn-link text-xs"
                onClick={() => {
                  const next = new URLSearchParams()
                  if (params.get('q')) next.set('q', params.get('q')!)
                  if (params.get('in')) next.set('in', params.get('in')!)
                  setParams(next)
                }}
              >
                Clear filters
              </button>
            </div>
          ) : null}

          {err && !data ? null : (
            <div
              className={`card p-5 transition-opacity ${results.isFetching && data ? 'opacity-60' : ''}`}
            >
              {!data && results.isLoading ? <PreprintListSkeleton /> : null}
              {data && data.results.length === 0 ? (
                <div className="py-10 text-center">
                  <p className="font-medium">No preprints match this search.</p>
                  <p className="text-muted mt-1 text-sm">
                    Try fewer words, truncation (memor*), OR between synonyms, or removing a filter.
                  </p>
                </div>
              ) : null}
              {data?.results.map((p) => (
                <PreprintCard key={p.id} p={p} />
              ))}
            </div>
          )}

          {data ? (
            <Pagination
              page={page}
              perPage={data.perPage}
              total={data.total}
              onPage={(p) => set('page', String(p))}
            />
          ) : null}
        </section>
      </div>
    </Page>
  )
}

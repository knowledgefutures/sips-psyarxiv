/**
 * Every preprint, for staff: search by title, author, ID, DOI, or submitter email; filter by
 * status, source, subject, year, and what is open on it; open one for its versions, history, and
 * actions (preprints/[id].tsx). An exact ID or DOI goes straight to the preprint.
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'

import { Table, TBODY, TD, TH, THEAD_ROW } from '~/components/admin/AdminNav'
import { Badge, Field, FilterBar, ModFrame, Segmented } from '~/components/moderation/frame'
import { Pager } from '~/components/moderation/Pager'
import { PurgeRemoved } from '~/components/staff/PurgeRemoved'
import { Empty, ErrorNote, formatDate, Loading } from '~/components/ui'
import { apiGet } from '~/lib/api-client'
import { formatNumber } from '~/lib/catalog'
import { useAppContext } from '~/lib/context'

interface Row {
  id: string
  title: string
  state: 'published' | 'withdrawn'
  /** Withdrawn with its files removed. */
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

interface Response {
  exactId: string | null
  /** Null when unfiltered: the status tab's count is the total. */
  total: number | null
  capped: boolean
  page: number
  perPage: number
  results: Row[]
  counts: { all: number; published: number; withdrawn: number; removed: number; version: number }
}

interface Subject {
  id: string
  name: string
  depth: number
  active: boolean
}

/** The Worker serves results up to 10,000 deep; past that, narrow the search. */
const MAX_PAGE = 200

const THIS_YEAR = new Date().getFullYear()
const YEARS = Array.from({ length: THIS_YEAR - 2015 }, (_, i) => THIS_YEAR - i)

function authors(r: Row): string {
  if (!r.firstAuthor) return ''
  return r.authorCount > 1 ? `${r.firstAuthor} +${r.authorCount - 1}` : r.firstAuthor
}

function Status({ r }: { r: Row }) {
  return (
    <div className="flex flex-col items-start gap-1">
      {r.state === 'withdrawn' ? <Badge>Withdrawn</Badge> : <Badge tone="success">Posted</Badge>}
      {r.purged ? (
        <Badge tone="danger">Purged</Badge>
      ) : r.filesRemoved && r.removalCategory !== 'osf' ? (
        <Badge tone="danger">Files removed</Badge>
      ) : null}
      {r.pendingVersion ? (
        <Link to={`/staff/preprints/${r.id}`} className="text-xs text-amber-800">
          v{r.pendingVersion} waiting
        </Link>
      ) : null}
      {r.withdrawalPending ? (
        <span className="text-accent-700 text-xs">Withdrawal requested</span>
      ) : null}
    </div>
  )
}

export default function StaffPreprints() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [text, setText] = useState(params.get('q') ?? '')
  const set = (k: string, v: string | null) => {
    const next = new URLSearchParams(params)
    if (v) next.set(k, v)
    else next.delete(k)
    if (k !== 'page') next.delete('page')
    setParams(next)
  }
  const qs = params.toString()
  const { data, error, isLoading, isPlaceholderData } = useQuery({
    queryKey: ['staff-preprints', qs],
    queryFn: () => apiGet<Response>(`/api/moderation/preprints?${qs}`),
    placeholderData: keepPreviousData,
  })
  const { data: subjects } = useQuery({
    queryKey: ['subjects-all'],
    queryFn: () => apiGet<{ subjects: Subject[] }>('/api/v1/subjects'),
    staleTime: 60 * 60_000,
  })
  const status = params.get('status') ?? 'all'
  const { data: ctx } = useAppContext()

  // A search that names one preprint by ID or DOI opens it.
  const exactId = !isPlaceholderData && params.get('go') ? data?.exactId : null
  useEffect(() => {
    if (exactId) navigate(`/staff/preprints/${exactId}`, { replace: true })
  }, [exactId, navigate])
  const c = data?.counts
  const tabTotal = c ? c[status as keyof typeof c] : 0
  const total = data?.total ?? tabTotal ?? 0

  return (
    <ModFrame title="Preprints">
      <Segmented
        label="Status"
        value={status}
        onChange={(k) => set('status', k === 'all' ? null : k)}
        options={[
          { key: 'all', label: 'All', count: c?.all },
          { key: 'published', label: 'Posted', count: c?.published },
          { key: 'version', label: 'New version waiting', count: c?.version },
          { key: 'withdrawn', label: 'Withdrawn', count: c?.withdrawn },
          { key: 'removed', label: 'Files removed', count: c?.removed },
        ]}
      />
      {status === 'removed' && ctx?.capabilities.isAdmin ? <PurgeRemoved /> : null}

      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault()
          const next = new URLSearchParams(params)
          const t = text.trim()
          if (t) next.set('q', t)
          else next.delete('q')
          next.set('go', '1')
          next.delete('page')
          setParams(next)
        }}
      >
        <FilterBar>
          <Field id="pq" label="Search" grow>
            <div className="flex gap-2">
              <input
                id="pq"
                type="search"
                className="input"
                placeholder="Title, author, ID, DOI, or submitter email"
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
              <button className="btn btn-secondary shrink-0">
                <Search className="h-4 w-4" aria-hidden="true" /> Search
              </button>
            </div>
          </Field>
        </FilterBar>
        <FilterBar>
          <Field id="psubject" label="Subject">
            <select
              id="psubject"
              className="input"
              value={params.get('subject') ?? ''}
              onChange={(e) => set('subject', e.target.value || null)}
            >
              <option value="">Any subject</option>
              {subjects?.subjects
                .filter((s) => s.active && s.depth === 0)
                .sort((a, b) => a.name.localeCompare(b.name))
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </select>
          </Field>
          <Field id="psource" label="Source">
            <select
              id="psource"
              className="input"
              value={params.get('source') ?? ''}
              onChange={(e) => set('source', e.target.value || null)}
            >
              <option value="">Any source</option>
              <option value="native">Submitted here</option>
              <option value="osf">From OSF</option>
            </select>
          </Field>
          <Field id="pyear" label="First posted">
            <select
              id="pyear"
              className="input"
              value={params.get('year') ?? ''}
              onChange={(e) => set('year', e.target.value || null)}
            >
              <option value="">Any year</option>
              {YEARS.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </Field>
          <Field id="phas" label="Has">
            <select
              id="phas"
              className="input"
              value={params.get('has') ?? ''}
              onChange={(e) => set('has', e.target.value || null)}
            >
              <option value="">Anything</option>
              <option value="journal">Journal article</option>
              <option value="withdrawal">Withdrawal request</option>
            </select>
          </Field>
          <Field id="psort" label="Sort">
            <select
              id="psort"
              className="input"
              value={params.get('sort') ?? (params.get('q') ? 'relevance' : 'newest')}
              onChange={(e) => set('sort', e.target.value)}
            >
              {params.get('q') ? <option value="relevance">Best match</option> : null}
              <option value="newest">Latest version</option>
              <option value="oldest">First posted</option>
              <option value="title">Title</option>
            </select>
          </Field>
        </FilterBar>
      </form>

      {isLoading ? (
        <Loading label="Loading preprints" variant="block" />
      ) : error || !data ? (
        <ErrorNote error={error ?? 'No data'} />
      ) : !data.results.length ? (
        <Empty title="No preprints match" />
      ) : (
        <div className={isPlaceholderData ? 'opacity-60 transition-opacity' : ''}>
          <Table caption="Preprints" minWidth="min-w-[52rem]">
            <thead>
              <tr className={THEAD_ROW}>
                <th scope="col" className={`${TH} w-20`}>
                  ID
                </th>
                <th scope="col" className={TH}>
                  Preprint
                </th>
                <th scope="col" className={`${TH} w-40`}>
                  Status
                </th>
                <th scope="col" className={`${TH} w-20 text-right`}>
                  Versions
                </th>
                <th scope="col" className={`${TH} w-32`}>
                  First posted
                </th>
                <th scope="col" className={`${TH} w-32`}>
                  Latest version
                </th>
                <th scope="col" className={`${TH} w-24`}>
                  Source
                </th>
              </tr>
            </thead>
            <tbody className={TBODY}>
              {data.results.map((r) => (
                <tr key={r.id} className="hover:bg-brand-50/50">
                  <td className={`${TD} font-mono text-[13px]`}>
                    <Link className="link no-underline" to={`/staff/preprints/${r.id}`}>
                      {r.id}
                    </Link>
                  </td>
                  <td className={TD}>
                    <Link
                      to={`/staff/preprints/${r.id}`}
                      className="text-ink hover:text-brand-700 font-medium"
                    >
                      {r.title}
                    </Link>
                    <div className="text-muted text-[13px]">
                      {[authors(r), r.subject].filter(Boolean).join(' · ')}
                    </div>
                  </td>
                  <td className={TD}>
                    <Status r={r} />
                  </td>
                  <td className={`${TD} text-right tabular-nums`}>{r.version}</td>
                  <td className={`${TD} text-ink-soft tabular-nums`}>
                    {formatDate(r.firstPostedAt)}
                  </td>
                  <td className={`${TD} text-ink-soft tabular-nums`}>
                    {formatDate(r.versionPostedAt)}
                  </td>
                  <td className={`${TD} text-ink-soft`}>{r.source === 'osf' ? 'OSF' : 'Here'}</td>
                </tr>
              ))}
            </tbody>
          </Table>
          <Pager
            page={data.page}
            perPage={data.perPage}
            total={total}
            more={data.capped}
            maxPage={MAX_PAGE}
            onPage={(p) => set('page', String(p))}
          />
          {total <= data.perPage ? (
            <p className="text-muted mt-3 text-sm tabular-nums">
              {formatNumber(total)} preprint{total === 1 ? '' : 's'}
            </p>
          ) : null}
        </div>
      )}
    </ModFrame>
  )
}

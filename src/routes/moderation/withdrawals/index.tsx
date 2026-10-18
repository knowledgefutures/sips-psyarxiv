/**
 * Author withdrawal requests: the ones made here, pending first, and — as a second tab — OSF's
 * history, with each author's reason and, on a decline, the moderator's message (W2, W3).
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'

import { RoleGate } from '~/components/moderation/Gate'
import { ModNav } from '~/components/moderation/ModNav'
import { Pager } from '~/components/moderation/Pager'
import { Empty, ErrorNote, formatDate, Loading, PageHeader, timeAgo } from '~/components/ui'
import { apiGet } from '~/lib/api-client'

interface Row {
  id: string
  preprintId: string
  reason: string
  state: 'pending' | 'approved' | 'declined'
  source: 'native' | 'osf'
  createdAt: string
  decidedAt: string | null
  title: string | null
  requesterName: string | null
  decidedByName: string | null
  declineMessage: string | null
}

interface Response {
  results: Row[]
  total: number
  page: number
  perPage: number
  counts: { source: string; state: string; n: number }[]
}

const TONE: Record<Row['state'], string> = {
  pending: 'border-amber-300 bg-amber-50 text-amber-900',
  approved: 'border-emerald-300 bg-emerald-50 text-emerald-900',
  declined: 'border-accent-400 bg-accent-50 text-accent-700',
}
const LABEL: Record<Row['state'], string> = {
  pending: 'Awaiting decision',
  approved: 'Approved',
  declined: 'Declined',
}

const tabClass = (on: boolean) =>
  `rounded-md px-3 py-1.5 text-sm font-medium ${on ? 'bg-brand-600 text-white' : 'text-ink-soft hover:bg-brand-50 hover:text-ink'}`

function List() {
  const [params, setParams] = useSearchParams()
  const source = params.get('source') === 'osf' ? 'osf' : 'native'
  const [text, setText] = useState(params.get('q') ?? '')
  const set = (k: string, v: string | null) => {
    const next = new URLSearchParams(params)
    if (v) next.set(k, v)
    else next.delete(k)
    if (k !== 'page') next.delete('page')
    if (k === 'source') {
      next.delete('state')
      next.delete('q')
      setText('')
    }
    setParams(next)
  }
  const qs = params.toString()
  const { data, isLoading, error } = useQuery({
    queryKey: ['mod-withdrawals', qs],
    queryFn: () => apiGet<Response>(`/api/moderation/withdrawals?${qs}`),
    placeholderData: keepPreviousData,
  })
  const count = (src: string, state?: string) =>
    (data?.counts ?? [])
      .filter((c) => c.source === src && (!state || c.state === state))
      .reduce((n, c) => n + c.n, 0)

  return (
    <div className="page py-8">
      <PageHeader
        eyebrow="Moderation"
        title="Withdrawal requests"
        subtitle="Accepted preprints are withdrawn only for documented legal or ethical reasons. The author's reason is kept whatever you decide."
      />
      <ModNav />

      <div
        role="group"
        aria-label="Which requests"
        className="mb-4 flex flex-wrap items-center gap-2"
      >
        <button
          type="button"
          className={tabClass(source === 'native')}
          aria-pressed={source === 'native'}
          onClick={() => set('source', null)}
        >
          Requests here ({count('native')})
        </button>
        <button
          type="button"
          className={tabClass(source === 'osf')}
          aria-pressed={source === 'osf'}
          onClick={() => set('source', 'osf')}
        >
          OSF history ({count('osf').toLocaleString('en')})
        </button>
      </div>

      {source === 'osf' ? (
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <form
            role="search"
            className="flex min-w-64 flex-1 gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              set('q', text.trim() || null)
            }}
          >
            <label htmlFor="wq" className="sr-only">
              Search titles, requesters and reasons
            </label>
            <input
              id="wq"
              className="input"
              placeholder="Search titles, requesters and reasons"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <button className="btn btn-secondary">
              <Search className="h-4 w-4" aria-hidden="true" /> Search
            </button>
          </form>
          <div>
            <label htmlFor="wstate" className="label">
              Outcome
            </label>
            <select
              id="wstate"
              className="input"
              value={params.get('state') ?? ''}
              onChange={(e) => set('state', e.target.value || null)}
            >
              <option value="">All</option>
              <option value="approved">
                Approved ({count('osf', 'approved').toLocaleString('en')})
              </option>
              <option value="declined">Declined ({count('osf', 'declined')})</option>
              <option value="pending">Pending on OSF ({count('osf', 'pending')})</option>
            </select>
          </div>
        </div>
      ) : null}

      {isLoading ? (
        <Loading />
      ) : error ? (
        <ErrorNote error={error} />
      ) : !data?.results.length ? (
        <Empty title={source === 'osf' ? 'Nothing matches' : 'No withdrawal requests'}>
          {source === 'osf'
            ? 'Try fewer words or another outcome.'
            : "Authors request withdrawal from the preprint's page. OSF's 3,547 past requests are under OSF history."}
        </Empty>
      ) : (
        <>
          <ul className="space-y-2.5">
            {data.results.map((w) => (
              <li key={w.id}>
                <Link
                  to={`/moderation/withdrawals/${w.id}`}
                  className={`card hover:border-brand-300 block px-4 py-3 ${w.source === 'osf' ? 'border-dashed' : ''}`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <span className="flex flex-wrap gap-1.5">
                        <span className={`badge ${TONE[w.state]}`}>
                          {w.source === 'osf' && w.state === 'pending'
                            ? 'Pending on OSF'
                            : LABEL[w.state]}
                        </span>
                        {w.source === 'osf' ? (
                          <span className="badge border-brand-200 bg-brand-50 text-brand-700">
                            On OSF
                          </span>
                        ) : null}
                      </span>
                      <div className="text-ink mt-1 font-serif text-lg">
                        {w.title ?? w.preprintId}
                      </div>
                      <p className="text-ink-soft mt-1 line-clamp-2 text-sm">
                        <span className="text-muted">Author’s reason: </span>“{w.reason}”
                      </p>
                      {w.declineMessage ? (
                        <p className="text-ink-soft mt-1 line-clamp-2 text-sm">
                          <span className="text-muted">Moderator: </span>“{w.declineMessage}”
                        </p>
                      ) : null}
                    </div>
                    <div className="text-muted shrink-0 text-right text-xs">
                      <div>
                        {w.requesterName ?? 'Unknown'} ·{' '}
                        {w.source === 'osf' ? formatDate(w.createdAt) : timeAgo(w.createdAt)}
                      </div>
                      {w.decidedAt ? (
                        <div className="mt-0.5">
                          {LABEL[w.state].toLowerCase()} by {w.decidedByName ?? 'a moderator'}{' '}
                          {w.source === 'osf' ? formatDate(w.decidedAt) : timeAgo(w.decidedAt)}
                        </div>
                      ) : null}
                    </div>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
          <Pager
            page={data.page}
            perPage={data.perPage}
            total={data.total}
            onPage={(p) => set('page', String(p))}
          />
        </>
      )}
    </div>
  )
}

export default function Withdrawals() {
  return (
    <RoleGate need="moderator">
      <List />
    </RoleGate>
  )
}

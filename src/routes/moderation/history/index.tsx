/**
 * OSF's moderation history, imported: every rejected submission (and the few still pending on
 * OSF) with the moderator's message, searchable. Read-only — the record moderators consult
 * when a name comes back, and the evidence base for the new message set.
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Search, UserRound, Users } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'

import { RoleGate } from '~/components/moderation/Gate'
import { ModNav } from '~/components/moderation/ModNav'
import { Pager } from '~/components/moderation/Pager'
import { Empty, ErrorNote, formatDate, Loading, PageHeader, timeAgo } from '~/components/ui'
import { apiGet } from '~/lib/api-client'

interface HistoryRow {
  id: string
  title: string
  state: 'rejected' | 'pending'
  version: number | null
  preprintId: string | null
  submittedAt: string | null
  decidedAt: string | null
  submitterId: string | null
  submitterName: string | null
  submitterSince: string | null
  submitterInferred: number
  authorCount: number
  message: string | null
  submitterRejections: number
}

interface HistoryResponse {
  results: HistoryRow[]
  total: number
  page: number
  perPage: number
  counts: Record<string, number>
}

const YEARS = Array.from({ length: 2026 - 2018 + 1 }, (_, i) => 2026 - i)

function HistoryList() {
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
  const { data, error, isLoading } = useQuery({
    queryKey: ['mod-history', qs],
    queryFn: () => apiGet<HistoryResponse>(`/api/moderation/history?${qs}`),
    placeholderData: keepPreviousData,
  })
  const state = params.get('state') ?? ''

  return (
    <div className="page py-8">
      <PageHeader
        eyebrow="Moderation"
        title="OSF history"
        subtitle="Every submission OSF's moderators rejected, with the message they sent, imported from OSF. Read-only: decisions here start with the move."
      />
      <ModNav />

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <form
          role="search"
          className="flex min-w-64 flex-1 gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            set('q', text.trim() || null)
          }}
        >
          <label htmlFor="hq" className="sr-only">
            Search titles, submitters and authors
          </label>
          <input
            id="hq"
            className="input"
            placeholder="Search titles, submitters and authors"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <button className="btn btn-secondary">
            <Search className="h-4 w-4" aria-hidden="true" /> Search
          </button>
        </form>
        <div>
          <label htmlFor="hstate" className="label">
            Outcome
          </label>
          <select
            id="hstate"
            className="input"
            value={state}
            onChange={(e) => set('state', e.target.value || null)}
          >
            <option value="">
              All (
              {((data?.counts['rejected'] ?? 0) + (data?.counts['pending'] ?? 0)).toLocaleString(
                'en',
              )}
              )
            </option>
            <option value="rejected">
              Rejected ({(data?.counts['rejected'] ?? 0).toLocaleString('en')})
            </option>
            <option value="pending">Pending on OSF ({data?.counts['pending'] ?? 0})</option>
          </select>
        </div>
        <div>
          <label htmlFor="hyear" className="label">
            Submitted in
          </label>
          <select
            id="hyear"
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
        </div>
      </div>

      <p className="text-muted mb-3 text-xs">
        OSF keeps few rejections from before 2025, so most of this history is from 2025–26.
      </p>

      {error ? <ErrorNote error={error} /> : null}
      {isLoading ? <Loading /> : null}
      {data && !data.results.length ? (
        <Empty title="Nothing matches">Try fewer words, or another year.</Empty>
      ) : null}
      {data?.results.length ? (
        <>
          <ul className="space-y-2">
            {data.results.map((r) => (
              <li key={r.id}>
                <Link
                  to={`/moderation/history/${r.id}`}
                  className="card hover:border-brand-300 block px-4 py-3 transition-colors"
                >
                  <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`badge ${
                            r.state === 'pending'
                              ? 'border-amber-300 bg-amber-50 text-amber-900'
                              : 'border-accent-400 bg-accent-50 text-accent-700'
                          }`}
                        >
                          {r.state === 'pending' ? 'Pending on OSF' : 'Rejected'}
                        </span>
                        {r.preprintId ? (
                          <span className="badge border-brand-200 bg-brand-50 text-brand-700">
                            Version {r.version ?? '?'} of a published preprint
                          </span>
                        ) : null}
                      </div>
                      <div className="text-ink mt-1 font-serif text-lg leading-snug">
                        {r.title || '(untitled)'}
                      </div>
                      <div className="text-ink-soft mt-0.5 flex flex-wrap items-center gap-x-3 text-sm">
                        <span className="inline-flex items-center gap-1">
                          {r.authorCount === 1 ? (
                            <UserRound className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <Users className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          {r.authorCount === 1 ? 'Solo author' : `${r.authorCount} authors`}
                        </span>
                        {r.submitterName ? (
                          <span>
                            {r.submitterInferred ? 'First author ' : 'Submitted by '}
                            <span className="text-ink">{r.submitterName}</span>
                            {r.submitterSince ? (
                              <span className="text-muted">
                                {' '}
                                · OSF account {timeAgo(r.submitterSince).replace(' ago', '')}
                              </span>
                            ) : null}
                          </span>
                        ) : null}
                        {r.submitterRejections > 1 ? (
                          <span className="text-accent-700">
                            {r.submitterRejections} rejections for this person
                          </span>
                        ) : null}
                      </div>
                      {r.message ? (
                        <p className="text-ink-soft mt-1.5 line-clamp-2 text-sm">“{r.message}”</p>
                      ) : null}
                    </div>
                    <div className="text-muted shrink-0 text-right text-xs">
                      {r.decidedAt
                        ? `Decided ${formatDate(r.decidedAt)}`
                        : `Submitted ${formatDate(r.submittedAt)}`}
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
      ) : null}
    </div>
  )
}

export default function ModerationHistory() {
  return (
    <RoleGate need="moderator">
      <HistoryList />
    </RoleGate>
  )
}

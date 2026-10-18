/**
 * OSF's moderation history, imported: every rejected submission (and the few still pending on
 * OSF) with the moderator's message, searchable. Read-only — the record moderators consult
 * when a name comes back, and the evidence base for the new message set.
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Search, UserRound, Users } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router'

import {
  Badge,
  Field,
  FilterBar,
  ListRow,
  RowMeta,
  ModFrame,
  RowList,
} from '~/components/moderation/frame'
import { RoleGate } from '~/components/moderation/Gate'
import { Pager } from '~/components/moderation/Pager'
import { Empty, ErrorNote, formatDate, Loading, timeAgo } from '~/components/ui'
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
  const { data, error, isLoading, isPlaceholderData } = useQuery({
    queryKey: ['mod-history', qs],
    queryFn: () => apiGet<HistoryResponse>(`/api/moderation/history?${qs}`),
    placeholderData: keepPreviousData,
  })
  const state = params.get('state') ?? ''

  return (
    <ModFrame
      title="OSF history"
      subtitle="Every submission OSF's moderators rejected, with the message they sent, imported from OSF. Read-only: decisions here start with the move."
    >
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault()
          set('q', text.trim() || null)
        }}
      >
        <FilterBar>
          <Field id="hq" label="Search" grow>
            <div className="flex gap-2">
              <input
                id="hq"
                type="search"
                className="input"
                placeholder="Titles, submitters and authors"
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
              <button className="btn btn-secondary shrink-0">
                <Search className="h-4 w-4" aria-hidden="true" /> Search
              </button>
            </div>
          </Field>
          <Field id="hstate" label="Outcome">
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
          </Field>
          <Field id="hyear" label="Submitted in">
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
          </Field>
        </FilterBar>
      </form>

      <p className="text-muted mb-3 text-xs">
        OSF keeps few rejections from before 2025, so most of this history is from 2025–26.
      </p>

      {error ? <ErrorNote error={error} /> : null}
      {isLoading ? <Loading label="Loading the history" rows={6} /> : null}
      {data && !data.results.length ? (
        <Empty title="Nothing matches">Try fewer words, or another year.</Empty>
      ) : null}
      {data?.results.length ? (
        <>
          <RowList stale={isPlaceholderData}>
            {data.results.map((r) => (
              <ListRow key={r.id} to={`/moderation/history/${r.id}`} osf>
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone={r.state === 'pending' ? 'warning' : 'danger'}>
                        {r.state === 'pending' ? 'Pending on OSF' : 'Rejected'}
                      </Badge>
                      {r.preprintId ? (
                        <Badge tone="brand">
                          Version {r.version ?? '?'} of a published preprint
                        </Badge>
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
                  <RowMeta>
                    {r.decidedAt
                      ? `Decided ${formatDate(r.decidedAt)}`
                      : `Submitted ${formatDate(r.submittedAt)}`}
                  </RowMeta>
                </div>
              </ListRow>
            ))}
          </RowList>
          <Pager
            page={data.page}
            perPage={data.perPage}
            total={data.total}
            onPage={(p) => set('page', String(p))}
          />
        </>
      ) : null}
    </ModFrame>
  )
}

export default function ModerationHistory() {
  return (
    <RoleGate need="moderator">
      <HistoryList />
    </RoleGate>
  )
}

/**
 * Author withdrawal requests: the ones made here, pending first, and — as a second tab — OSF's
 * history, with each author's reason and, on a decline, the moderator's message (W2, W3).
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Search } from 'lucide-react'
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
  Segmented,
} from '~/components/moderation/frame'
import { RoleGate } from '~/components/moderation/Gate'
import { Pager } from '~/components/moderation/Pager'
import { Empty, ErrorNote, formatDate, Loading, timeAgo } from '~/components/ui'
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

const STATE_TONE = {
  pending: 'warning',
  approved: 'success',
  declined: 'danger',
} as const
const LABEL: Record<Row['state'], string> = {
  pending: 'Awaiting decision',
  approved: 'Approved',
  declined: 'Declined',
}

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
  const { data, isLoading, error, isPlaceholderData } = useQuery({
    queryKey: ['mod-withdrawals', qs],
    queryFn: () => apiGet<Response>(`/api/moderation/withdrawals?${qs}`),
    placeholderData: keepPreviousData,
  })
  const count = (src: string, state?: string) =>
    (data?.counts ?? [])
      .filter((c) => c.source === src && (!state || c.state === state))
      .reduce((n, c) => n + c.n, 0)

  return (
    <ModFrame
      title="Withdrawal requests"
      subtitle="Accepted preprints are withdrawn only for documented legal or ethical reasons. The author's reason remains on the record regardless of the decision."
    >
      <Segmented
        label="Which requests"
        value={source}
        onChange={(k) => set('source', k === 'osf' ? 'osf' : null)}
        options={[
          {
            key: 'native',
            label: 'Requests here',
            count: data ? count('native') : undefined,
          },
          {
            key: 'osf',
            label: 'OSF history',
            count: data ? count('osf') : undefined,
          },
        ]}
      />

      {source === 'osf' ? (
        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault()
            set('q', text.trim() || null)
          }}
        >
          <FilterBar>
            <Field id="wq" label="Search" grow>
              <div className="flex gap-2">
                <input
                  id="wq"
                  type="search"
                  className="input"
                  placeholder="Titles, requesters and reasons"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
                <button className="btn btn-secondary shrink-0">
                  <Search className="h-4 w-4" aria-hidden="true" /> Search
                </button>
              </div>
            </Field>
            <Field id="wstate" label="Outcome">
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
            </Field>
          </FilterBar>
        </form>
      ) : null}

      {isLoading ? (
        <Loading label="Loading withdrawal requests" rows={4} />
      ) : error ? (
        <ErrorNote error={error} />
      ) : !data?.results.length ? (
        <Empty title={source === 'osf' ? 'No matching requests' : 'No withdrawal requests'}>
          {source === 'osf'
            ? 'Try fewer search terms or another outcome.'
            : "Authors request withdrawal from the preprint's page. The 3,547 earlier requests made on OSF are listed under OSF history."}
        </Empty>
      ) : (
        <>
          <RowList stale={isPlaceholderData}>
            {data.results.map((w) => (
              <ListRow key={w.id} to={`/moderation/withdrawals/${w.id}`} osf={w.source === 'osf'}>
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                  <div className="min-w-0 flex-1">
                    <span className="flex flex-wrap gap-1.5">
                      <Badge tone={STATE_TONE[w.state]}>
                        {w.source === 'osf' && w.state === 'pending'
                          ? 'Pending on OSF'
                          : LABEL[w.state]}
                      </Badge>
                      {w.source === 'osf' ? <Badge tone="brand">On OSF</Badge> : null}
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
                  <RowMeta>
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
      )}
    </ModFrame>
  )
}

export default function Withdrawals() {
  return (
    <RoleGate need="moderator">
      <List />
    </RoleGate>
  )
}

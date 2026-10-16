/** Author withdrawal requests, pending first. */
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'

import { RoleGate } from '~/components/moderation/Gate'
import { ModNav } from '~/components/moderation/ModNav'
import { Empty, ErrorNote, Loading, PageHeader, timeAgo } from '~/components/ui'
import { apiGet } from '~/lib/api-client'

interface Row {
  id: string
  preprintId: string
  reason: string
  state: 'pending' | 'approved' | 'declined'
  createdAt: string
  decidedAt: string | null
  title: string | null
  requesterName: string | null
  decidedByName: string | null
}

const TONE: Record<Row['state'], string> = {
  pending: 'border-amber-300 bg-amber-50 text-amber-900',
  approved: 'border-line bg-paper text-ink-soft',
  declined: 'border-line bg-paper text-ink-soft',
}

function List() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['mod-withdrawals'],
    queryFn: () => apiGet<{ results: Row[] }>('/api/moderation/withdrawals'),
  })
  return (
    <div className="page py-8">
      <PageHeader
        eyebrow="Moderation"
        title="Withdrawal requests"
        subtitle="Accepted preprints are withdrawn only for documented legal or ethical reasons. The author's reason is kept whatever you decide."
      />
      <ModNav />
      {isLoading ? (
        <Loading />
      ) : error ? (
        <ErrorNote error={error} />
      ) : !data?.results.length ? (
        <Empty title="No withdrawal requests">
          Authors request withdrawal from the preprint's page.
        </Empty>
      ) : (
        <ul className="space-y-2.5">
          {data.results.map((w) => (
            <li key={w.id}>
              <Link
                to={`/moderation/withdrawals/${w.id}`}
                className="card hover:border-brand-300 block px-4 py-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <span className={`badge ${TONE[w.state]}`}>
                      {w.state === 'pending' ? 'Awaiting decision' : w.state}
                    </span>
                    <div className="text-ink mt-1 font-serif text-lg">
                      {w.title ?? w.preprintId}
                    </div>
                    <p className="text-ink-soft mt-1 line-clamp-2 text-sm">“{w.reason}”</p>
                  </div>
                  <div className="text-muted shrink-0 text-right text-xs">
                    <div>
                      {w.requesterName ?? 'Unknown'} · {timeAgo(w.createdAt)}
                    </div>
                    {w.decidedAt ? (
                      <div className="mt-0.5">
                        {w.state} by {w.decidedByName ?? 'a moderator'} {timeAgo(w.decidedAt)}
                      </div>
                    ) : null}
                  </div>
                </div>
              </Link>
            </li>
          ))}
        </ul>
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

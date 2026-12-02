/**
 * Staff overview: what is waiting, moderation over time (OSF's history and this site's, as one
 * series), and each moderator's decisions. Moderators and admins; new feedback is admins' only.
 */
import { useQuery } from '@tanstack/react-query'
import { lazy, Suspense, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'

import { Table, TBODY, TD, TH, THEAD_ROW } from '~/components/admin/AdminNav'
import { RoleGate } from '~/components/moderation/Gate'
import { ErrorNote, formatDate, Loading, Page, PageHeader, timeAgo } from '~/components/ui'
import { apiGet } from '~/lib/api-client'
import { useAppContext } from '~/lib/context'

// The charts' library (recharts, about 370 kB) loads only when the overview draws them, not with
// the page or when the staff pages are fetched ahead of time (#200).
const Trends = lazy(() => import('~/components/staff/Trends').then((m) => ({ default: m.Trends })))

interface Overview {
  queue: {
    pending: number
    oldestPending: string | null
    newVersions: number
    withAuthors: number
    withdrawals: number
    oldestWithdrawal: string | null
    flagged: number
    feedback: number
  }
  moderators: {
    id: string
    name: string
    active: boolean
    osfLinked: boolean
    last30: number
    here: number
    osf: number
    lastAt: string | null
  }[]
}

function GoToPreprint() {
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  return (
    <form
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        const t = q.trim()
        if (t) navigate(`/staff/preprints?q=${encodeURIComponent(t)}&go=1`)
      }}
    >
      <label htmlFor="goto" className="sr-only">
        Go to a preprint
      </label>
      <input
        id="goto"
        className="input w-72"
        placeholder="Preprint ID, DOI, or title"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <button type="submit" className="btn btn-primary">
        Go
      </button>
    </form>
  )
}

function Waiting({
  to,
  label,
  value,
  hint,
}: {
  to: string
  label: string
  value: number
  hint?: ReactNode
}) {
  return (
    <Link to={to} className="card hover:border-brand-300 block p-4 transition-colors">
      <div className="text-muted text-xs font-medium">{label}</div>
      <div className="text-ink mt-1 text-3xl font-semibold tracking-tight">{value}</div>
      <div className="text-muted mt-1 min-h-4 text-xs">{hint}</div>
    </Link>
  )
}

export default function StaffOverview() {
  const { data: ctx } = useAppContext()
  const admin = !!ctx?.capabilities.isAdmin
  const { data, isLoading, error } = useQuery({
    queryKey: ['staff-overview'],
    queryFn: () => apiGet<Overview>('/api/moderation/overview'),
    refetchInterval: 60_000,
  })
  const q = data?.queue
  return (
    <RoleGate need="moderator">
      <Page>
        <PageHeader title="Overview" actions={<GoToPreprint />} />
        {isLoading ? (
          <Loading label="Loading the overview" variant="block" />
        ) : error || !data || !q ? (
          <ErrorNote error={error ?? 'No data'} />
        ) : (
          <div className="space-y-10">
            <section aria-labelledby="waiting-h">
              <h2 id="waiting-h" className="mb-3 text-lg">
                Waiting
              </h2>
              <div
                className={`grid grid-cols-2 gap-3 ${admin ? 'lg:grid-cols-5' : 'lg:grid-cols-4'}`}
              >
                <Waiting
                  to="/staff/submissions"
                  label="Submissions"
                  value={q.pending}
                  hint={
                    q.oldestPending
                      ? `Oldest ${timeAgo(q.oldestPending)}${q.newVersions ? ` · ${q.newVersions} new version${q.newVersions === 1 ? '' : 's'}` : ''}`
                      : null
                  }
                />
                <Waiting
                  to="/staff/withdrawals"
                  label="Withdrawal requests"
                  value={q.withdrawals}
                  hint={q.oldestWithdrawal ? `Oldest ${timeAgo(q.oldestWithdrawal)}` : null}
                />
                <Waiting to="/staff/submissions?tab=flagged" label="Flagged" value={q.flagged} />
                <Waiting
                  to="/staff/submissions?tab=with_authors"
                  label="Back with authors"
                  value={q.withAuthors}
                />
                {admin ? (
                  <Waiting to="/staff/feedback" label="New feedback" value={q.feedback} />
                ) : null}
              </div>
            </section>

            <Suspense fallback={<Loading label="Loading the charts" rows={4} />}>
              <Trends />
            </Suspense>

            <section aria-labelledby="moderators-h">
              <h2 id="moderators-h" className="mb-3 text-lg">
                Moderators
              </h2>
              <Table caption="Decisions per moderator">
                <thead>
                  <tr className={THEAD_ROW}>
                    <th scope="col" className={TH}>
                      Moderator
                    </th>
                    <th scope="col" className={`${TH} text-right`}>
                      Last 30 days
                    </th>
                    <th scope="col" className={`${TH} text-right`}>
                      Here
                    </th>
                    <th scope="col" className={`${TH} text-right`}>
                      On OSF
                    </th>
                    <th scope="col" className={TH}>
                      Last decision
                    </th>
                  </tr>
                </thead>
                <tbody className={TBODY}>
                  {data.moderators.map((m) => (
                    <tr key={m.id}>
                      <td className={TD}>
                        <Link className="link" to={`/staff/decisions?moderator=${m.id}`}>
                          {m.name}
                        </Link>
                        {m.active ? null : <span className="text-muted text-xs"> · inactive</span>}
                      </td>
                      <td className={`${TD} text-right tabular-nums`}>{m.last30}</td>
                      <td className={`${TD} text-right tabular-nums`}>
                        {m.here.toLocaleString('en')}
                      </td>
                      <td className={`${TD} text-right tabular-nums`}>
                        {m.osfLinked ? (
                          m.osf.toLocaleString('en')
                        ) : (
                          <span className="text-muted">Not linked</span>
                        )}
                      </td>
                      <td className={`${TD} text-muted`}>
                        {m.lastAt ? formatDate(m.lastAt) : '–'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </section>
          </div>
        )}
      </Page>
    </RoleGate>
  )
}

/** Admin overview: the moderation numbers the team asked for (crum M15) and where to go next. */
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'

import { AdminFrame, Stat } from '~/components/admin/AdminNav'
import { ErrorNote, Loading, timeAgo } from '~/components/ui'
import { apiGet } from '~/lib/api-client'

interface Stats {
  queue: {
    pending: number
    oldestPending: string | null
    withAuthors: number
    withdrawalsPending: number
    moderators: number
    accounts: number
  }
  flow: {
    submitted7: number | null
    submitted30: number | null
    decided7: number | null
    decided30: number | null
  }
  decisions: Record<string, number>
  medianHoursToDecision: number | null
  activeModerators: { id: string; name: string; n: number }[]
  submissionsByDay: { day: string; n: number }[]
}

const KIND_LABEL: Record<string, string> = {
  accept: 'Accepted',
  request_revisions: 'Revisions requested',
  reject: 'Rejected',
  decline: 'Declined',
}

function hours(h: number | null): string {
  if (h == null) return '—'
  return h < 48 ? `${Math.round(h)} h` : `${(h / 24).toFixed(1)} d`
}

export default function AdminHome() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['admin-stats'],
    queryFn: () => apiGet<Stats>('/api/admin/stats'),
  })
  const max = Math.max(1, ...(data?.submissionsByDay.map((d) => d.n) ?? [1]))
  return (
    <AdminFrame
      title="Overview"
      subtitle="Moderation at a glance. Figures cover submissions made on this site."
    >
      {isLoading ? (
        <Loading />
      ) : error || !data ? (
        <ErrorNote error={error ?? 'No data'} />
      ) : (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat
              label="In the queue"
              value={data.queue.pending}
              hint={
                data.queue.oldestPending
                  ? `Oldest submitted ${timeAgo(data.queue.oldestPending)}`
                  : 'Nothing waiting'
              }
            />
            <Stat
              label="Median time to decision"
              value={hours(data.medianHoursToDecision)}
              hint="Last 30 days. The target is 24–72 h."
            />
            <Stat
              label="Submitted"
              value={data.flow.submitted7 ?? 0}
              hint={`${data.flow.submitted30 ?? 0} in 30 days`}
            />
            <Stat
              label="Decided"
              value={data.flow.decided7 ?? 0}
              hint={`${data.flow.decided30 ?? 0} in 30 days`}
            />
            <Stat
              label="Back with authors"
              value={data.queue.withAuthors}
              hint="Revisions requested"
            />
            <Stat
              label="Withdrawal requests"
              value={data.queue.withdrawalsPending}
              hint={
                <Link className="link" to="/moderation/withdrawals">
                  Review
                </Link>
              }
            />
            <Stat
              label="Moderators"
              value={data.queue.moderators}
              hint={`${data.activeModerators.length} active in 30 days`}
            />
            <Stat label="Accounts" value={data.queue.accounts} />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="card p-5">
              <h2 className="text-lg">Decisions, last 30 days</h2>
              <ul className="mt-3 space-y-2 text-sm">
                {Object.keys(KIND_LABEL).map((k) => (
                  <li key={k} className="border-line flex justify-between border-b pb-1.5">
                    <span className="text-ink-soft">{KIND_LABEL[k]}</span>
                    <span className="font-medium tabular-nums">{data.decisions[k] ?? 0}</span>
                  </li>
                ))}
              </ul>
            </section>
            <section className="card p-5">
              <h2 className="text-lg">Active moderators</h2>
              {data.activeModerators.length ? (
                <ul className="mt-3 space-y-2 text-sm">
                  {data.activeModerators.map((m) => (
                    <li key={m.id} className="border-line flex justify-between border-b pb-1.5">
                      <span className="text-ink-soft">{m.name}</span>
                      <span className="font-medium tabular-nums">{m.n} decisions</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted mt-3 text-sm">No decisions in the last 30 days.</p>
              )}
            </section>
          </div>

          <section className="card p-5">
            <h2 className="text-lg">Submissions per day, last 30 days</h2>
            {data.submissionsByDay.length ? (
              <div
                className="mt-4 flex h-32 items-end gap-1"
                role="img"
                aria-label="Submissions per day"
              >
                {data.submissionsByDay.map((d) => (
                  <div
                    key={d.day}
                    className="flex flex-1 flex-col items-center gap-1"
                    title={`${d.day}: ${d.n}`}
                  >
                    <div
                      className="bg-brand-400 w-full rounded-t"
                      style={{ height: `${(d.n / max) * 100}%` }}
                    />
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-muted mt-3 text-sm">No submissions yet.</p>
            )}
          </section>
        </div>
      )}
    </AdminFrame>
  )
}

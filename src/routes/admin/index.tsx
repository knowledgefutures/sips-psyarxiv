/** Admin overview: the moderation numbers the team asked for (crum M15) and where to go next. */
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'

import { AdminFrame, Card, KeyValueList, Stat, StatGrid } from '~/components/admin/AdminNav'
import { formatHours, recentMedianHours, useOsfImport } from '~/components/admin/osf'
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

/** Headline numbers from the OSF import, linking to its page. */
function OsfCard() {
  const { data } = useOsfImport()
  const s = data?.summary
  if (!s) return null
  const first = data.monthly[0]?.month
  return (
    <Card
      title="PsyArXiv on OSF"
      className="border-brand-200 bg-brand-50/40 border-dashed"
      action={
        <Link className="btn-link" to="/admin/osf">
          The OSF import →
        </Link>
      }
    >
      <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <dt className="text-muted text-xs">
            Review actions{first ? ` since ${first.slice(0, 4)}` : ''}
          </dt>
          <dd className="text-ink font-serif text-2xl tabular-nums">
            {s.reviewActions.toLocaleString('en')}
          </dd>
        </div>
        <div>
          <dt className="text-muted text-xs">Withdrawal requests</dt>
          <dd className="text-ink font-serif text-2xl tabular-nums">
            {s.withdrawalRequests.toLocaleString('en')}
          </dd>
        </div>
        <div>
          <dt className="text-muted text-xs">Median time to decision, last 12 months</dt>
          <dd className="text-ink font-serif text-2xl tabular-nums">
            {formatHours(recentMedianHours(data.monthly))}
          </dd>
        </div>
        <div>
          <dt className="text-muted text-xs">Moderators on OSF</dt>
          <dd className="text-ink font-serif text-2xl tabular-nums">{s.moderators}</dd>
        </div>
      </dl>
    </Card>
  )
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
        <Loading label="Loading the overview" variant="block" />
      ) : error || !data ? (
        <ErrorNote error={error ?? 'No data'} />
      ) : (
        <div className="space-y-6">
          <OsfCard />
          <StatGrid>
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
                <Link className="btn-link text-xs" to="/moderation/withdrawals">
                  Review →
                </Link>
              }
            />
            <Stat
              label="Moderators"
              value={data.queue.moderators}
              hint={`${data.activeModerators.length} active in 30 days`}
            />
            <Stat label="Accounts" value={data.queue.accounts} />
          </StatGrid>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Decisions, last 30 days">
              <KeyValueList
                items={Object.keys(KIND_LABEL).map((k) => ({
                  key: k,
                  label: KIND_LABEL[k],
                  value: data.decisions[k] ?? 0,
                }))}
              />
            </Card>
            <Card title="Active moderators">
              <KeyValueList
                empty="No decisions in the last 30 days."
                items={data.activeModerators.map((m) => ({
                  key: m.id,
                  label: m.name,
                  value: `${m.n} decisions`,
                }))}
              />
            </Card>
          </div>

          <Card title="Submissions per day, last 30 days">
            {data.submissionsByDay.length ? (
              <div
                className="flex h-32 items-end gap-1"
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
              <p className="text-muted text-sm">No submissions yet.</p>
            )}
          </Card>
        </div>
      )}
    </AdminFrame>
  )
}

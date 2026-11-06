/** Admin overview: the moderation numbers the team asked for (crum M15) and where to go next. */
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'

import {
  AdminFrame,
  Card,
  Stat,
  StatGrid,
  Table,
  TBODY,
  TD,
  TH,
  THEAD_ROW,
} from '~/components/admin/AdminNav'
import { formatHours, recentMedianHours, useOsfImport } from '~/components/admin/osf'
import { ErrorNote, formatDate, Loading, timeAgo } from '~/components/ui'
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
  decisionsAllTime: Record<string, number>
  medianHoursToDecision: number | null
  /** Moderators and admins, with their decisions here and on OSF (once OSF is linked). */
  moderators: {
    id: string
    name: string
    osfLinked: boolean
    last30: number
    here: number
    osf: number
    lastAt: string | null
  }[]
  submissionsByDay: { day: string; n: number }[]
}

const KIND_LABEL: Record<string, string> = {
  accept: 'Accepted',
  request_revisions: 'Revisions requested',
  reject: 'Rejected',
  decline: 'Declined',
}

function hours(h: number | null): string {
  if (h == null) return '–'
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
      subtitle="Moderation activity on this site, and each moderator's decisions here and on OSF."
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
                  : 'Queue empty'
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
              hint={`${data.moderators.filter((m) => m.last30 > 0).length} active in 30 days`}
            />
            <Stat label="Accounts" value={data.queue.accounts} />
          </StatGrid>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Decisions here">
              <table className="w-full text-sm tabular-nums">
                <caption className="sr-only">Decisions made on this site</caption>
                <thead>
                  <tr className="text-muted border-line border-b text-left text-xs">
                    <th scope="col" className="pb-1.5 font-medium">
                      Decision
                    </th>
                    <th scope="col" className="pb-1.5 text-right font-medium">
                      Last 30 days
                    </th>
                    <th scope="col" className="pb-1.5 text-right font-medium">
                      All time
                    </th>
                  </tr>
                </thead>
                <tbody className={TBODY}>
                  {Object.keys(KIND_LABEL).map((k) => (
                    <tr key={k}>
                      <th scope="row" className="text-ink-soft py-1.5 text-left font-normal">
                        {KIND_LABEL[k]}
                      </th>
                      <td className="py-1.5 text-right font-medium">{data.decisions[k] ?? 0}</td>
                      <td className="py-1.5 text-right">{data.decisionsAllTime[k] ?? 0}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-muted mt-3 text-xs">
                Decisions made on OSF are under PsyArXiv on OSF above and, per moderator, below.
              </p>
            </Card>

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

          <section aria-labelledby="moderators-heading">
            <h2 id="moderators-heading" className="mb-1 text-lg">
              Moderators
            </h2>
            <p className="text-muted mb-3 text-sm">
              Decisions on OSF count once the moderator&rsquo;s OSF account is linked: by signing in
              with OSF, or with an ORCID iD that OSF verified. Each name opens their decision
              history.
            </p>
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
                      <Link className="link" to={`/moderation/history?moderator=${m.id}`}>
                        {m.name}
                      </Link>
                    </td>
                    <td className={`${TD} text-right tabular-nums`}>{m.last30}</td>
                    <td className={`${TD} text-right tabular-nums`}>{m.here}</td>
                    <td className={`${TD} text-right tabular-nums`}>
                      {m.osfLinked ? (
                        m.osf.toLocaleString('en')
                      ) : (
                        <span className="text-muted">Not linked</span>
                      )}
                    </td>
                    <td className={`${TD} text-muted`}>{m.lastAt ? formatDate(m.lastAt) : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </section>
        </div>
      )}
    </AdminFrame>
  )
}

/**
 * The OSF import: what came over from OSF (tools/osf/build.mjs), PsyArXiv's moderation history
 * as monthly statistics, the moderator roster to invite, and the provider settings. Two parts of
 * the import are still arriving: file revision history (the scrape finishes Monday morning) and
 * view/download counts (awaiting an export from COS).
 */
import { useState } from 'react'
import { Link } from 'react-router'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

import { AdminFrame, Stat } from '~/components/admin/AdminNav'
import { formatHours, recentMedianHours, useOsfImport, type OsfMonth } from '~/components/admin/osf'
import { ErrorNote, formatDate, Loading, timeAgo } from '~/components/ui'

const n = (v: number | null | undefined) => (v ?? 0).toLocaleString('en')

function stripHtml(s: unknown): string {
  return typeof s === 'string'
    ? s
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/\s+/g, ' ')
        .trim()
    : ''
}

/** A chart with its numbers available as a table, for screen readers and for checking. */
function ChartCard({
  title,
  subtitle,
  rows,
  columns,
  children,
}: {
  title: string
  subtitle?: string
  rows: OsfMonth[]
  columns: { label: string; value: (m: OsfMonth) => string | number }[]
  children: React.ReactElement
}) {
  return (
    <section className="card p-5">
      <h2 className="text-lg">{title}</h2>
      {subtitle ? <p className="text-muted text-sm">{subtitle}</p> : null}
      <div className="mt-4 h-64" aria-hidden="true">
        <ResponsiveContainer width="100%" height="100%">
          {children}
        </ResponsiveContainer>
      </div>
      <details className="mt-3 text-sm">
        <summary className="link cursor-pointer">Show as a table</summary>
        <div className="mt-2 max-h-72 overflow-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <caption className="sr-only">{title}</caption>
            <thead>
              <tr className="border-line border-b">
                <th scope="col" className="py-1 pr-3 font-medium">
                  Month
                </th>
                {columns.map((c) => (
                  <th key={c.label} scope="col" className="py-1 pr-3 font-medium">
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...rows].reverse().map((m) => (
                <tr key={m.month} className="border-line border-b">
                  <th scope="row" className="py-1 pr-3 font-normal">
                    {m.month}
                  </th>
                  {columns.map((c) => (
                    <td key={c.label} className="py-1 pr-3">
                      {c.value(m)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  )
}

const RANGES = [
  { key: '24', label: 'Last 2 years', months: 24 },
  { key: '60', label: 'Last 5 years', months: 60 },
  { key: 'all', label: 'Since 2018', months: 0 },
]

export default function OsfImportPage() {
  const { data, isLoading, error } = useOsfImport()
  const [range, setRange] = useState('24')
  const months = RANGES.find((r) => r.key === range)?.months ?? 24

  return (
    <AdminFrame
      title="OSF import"
      subtitle="What came over from OSF, and PsyArXiv's moderation history there since 2018."
    >
      {isLoading ? (
        <Loading />
      ) : error || !data ? (
        <ErrorNote error={error ?? 'No data'} />
      ) : !data.summary ? (
        <p className="text-muted text-sm">
          The OSF import hasn't been loaded into this database yet.
        </p>
      ) : (
        <OsfBody data={data} months={months} range={range} setRange={setRange} />
      )}
    </AdminFrame>
  )
}

function OsfBody({
  data,
  months,
  range,
  setRange,
}: {
  data: NonNullable<ReturnType<typeof useOsfImport>['data']>
  months: number
  range: string
  setRange: (r: string) => void
}) {
  const s = data.summary!
  const rows = months ? data.monthly.slice(-months) : data.monthly
  const fileTotal = s.fileHistories.of
  const fileDone = Math.max(data.versions.withFileHistory, s.fileHistories.scraped)
  const p = data.provider ?? {}

  return (
    <div className="space-y-8">
      <p className="text-muted text-sm">
        Imported {data.importedAt ? formatDate(data.importedAt, true) : '—'} from the OSF API with a
        PsyArXiv admin key. Re-running the import refreshes everything below.
      </p>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label="Preprints"
          value={n(s.catalog)}
          hint={`${n(s.publishedWorks)} published · ${n(s.withdrawnWorks)} withdrawn · ${n(s.publicVersions)} versions`}
        />
        <Stat
          label="Review actions"
          value={n(s.reviewActions)}
          hint="Every submit, accept, reject and withdrawal since 2018, with the moderator's message"
        />
        <Stat
          label="Rejected submissions"
          value={n(s.historySubmissions.rejected)}
          hint={
            <Link className="link" to="/moderation/history">
              Browse the history ({s.historySubmissions.pending} still pending on OSF)
            </Link>
          }
        />
        <Stat
          label="Withdrawal requests"
          value={n(s.withdrawalRequests)}
          hint={
            <Link className="link" to="/moderation/withdrawals?source=osf">
              With the authors' reasons and the decisions
            </Link>
          }
        />
        <Stat
          label="People"
          value={n(s.people)}
          hint={`${n(s.peopleWithVerifiedOrcid)} with an ORCID verified by OSF · ${n(s.peopleWithAffiliation)} with an institution`}
        />
        <Stat
          label="Moderators on OSF"
          value={n(s.moderators)}
          hint={
            <a className="link" href="#roster">
              Invite them below
            </a>
          }
        />
        <Stat
          label="Linked OSF projects"
          value={n(s.linkedProjects.scraped)}
          hint={`${n(s.linkedProjects.public)} public · ${n(s.linkedProjects.private)} private · ${n(s.linkedProjects.deleted)} deleted`}
        />
        <Stat
          label="Messages from history"
          value={n(s.messageTemplatesFromHistory)}
          hint={
            <Link className="link" to="/admin/messages">
              Now the message set, ranked by use
            </Link>
          }
        />
      </div>

      <section aria-labelledby="pending-h" className="grid gap-4 md:grid-cols-2">
        <h2 id="pending-h" className="sr-only">
          Still arriving
        </h2>
        <div className="card border-dashed p-5">
          <div className="text-muted text-xs font-semibold tracking-wide uppercase">
            Still arriving
          </div>
          <h3 className="mt-1 text-lg">File revision history</h3>
          <p className="text-ink-soft mt-1 text-sm">
            {n(fileDone)} of {n(fileTotal)} versions imported. Pre-2025 preprints kept earlier
            manuscripts as file revisions; the scrape completes Monday early morning, then they
            appear on each preprint.
          </p>
          <div
            className="bg-brand-50 mt-3 h-2 overflow-hidden rounded-full"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={fileTotal}
            aria-valuenow={fileDone}
            aria-label="File revision history imported"
          >
            <div
              className="bg-brand-500 h-full"
              style={{ width: `${fileTotal ? Math.min(100, (fileDone / fileTotal) * 100) : 0}%` }}
            />
          </div>
        </div>
        <div className="card border-dashed p-5">
          <div className="text-muted text-xs font-semibold tracking-wide uppercase">
            Still arriving
          </div>
          <h3 className="mt-1 text-lg">Views and downloads</h3>
          <p className="text-ink-soft mt-1 text-sm">
            OSF doesn't expose preprint metrics through its API. Awaiting an export from COS; counts
            will show on preprint pages and here once it lands.
          </p>
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl">Moderation on OSF, month by month</h2>
        <div role="group" aria-label="Range" className="flex gap-1">
          {RANGES.map((r) => (
            <button
              key={r.key}
              type="button"
              aria-pressed={range === r.key}
              onClick={() => setRange(r.key)}
              className={`rounded-md px-3 py-1.5 text-sm ${range === r.key ? 'bg-brand-600 text-white' : 'text-ink-soft hover:bg-brand-50'}`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>
      <p className="text-muted -mt-6 text-sm">
        Median time to decision over the last 12 months:{' '}
        <strong className="text-ink">{formatHours(recentMedianHours(data.monthly))}</strong> (target
        24–72 h).
      </p>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title="Submissions and decisions"
          subtitle="Submitted, accepted and rejected per month"
          rows={rows}
          columns={[
            { label: 'Submitted', value: (m) => m.submitted },
            { label: 'Accepted', value: (m) => m.accepted },
            { label: 'Rejected', value: (m) => m.rejected },
            { label: 'Withdrawn', value: (m) => m.withdrawn },
          ]}
        >
          <LineChart data={rows}>
            <CartesianGrid stroke="var(--line)" vertical={false} />
            <XAxis dataKey="month" tick={{ fontSize: 11 }} minTickGap={24} />
            <YAxis tick={{ fontSize: 11 }} width={40} />
            <Tooltip />
            <Legend />
            <Line
              type="monotone"
              dataKey="submitted"
              name="Submitted"
              stroke="var(--brand)"
              dot={false}
              strokeWidth={2}
            />
            <Line
              type="monotone"
              dataKey="accepted"
              name="Accepted"
              stroke="var(--ink-soft)"
              dot={false}
              strokeWidth={2}
            />
            <Line
              type="monotone"
              dataKey="rejected"
              name="Rejected"
              stroke="var(--accent)"
              dot={false}
              strokeWidth={2}
              strokeDasharray="5 3"
            />
          </LineChart>
        </ChartCard>

        <ChartCard
          title="Time to decision"
          subtitle="Median hours from submission to accept or reject"
          rows={rows}
          columns={[{ label: 'Median', value: (m) => formatHours(m.medianHoursToDecision) }]}
        >
          <LineChart data={rows}>
            <CartesianGrid stroke="var(--line)" vertical={false} />
            <XAxis dataKey="month" tick={{ fontSize: 11 }} minTickGap={24} />
            <YAxis tick={{ fontSize: 11 }} width={40} unit=" h" />
            <Tooltip formatter={(v) => formatHours(Number(v))} />
            <Line
              type="monotone"
              dataKey="medianHoursToDecision"
              name="Median hours"
              stroke="var(--brand)"
              dot={false}
              strokeWidth={2}
              connectNulls
            />
          </LineChart>
        </ChartCard>

        <ChartCard
          title="Active moderators"
          subtitle="People who accepted or rejected something that month"
          rows={rows}
          columns={[{ label: 'Moderators', value: (m) => m.activeModerators }]}
        >
          <BarChart data={rows}>
            <CartesianGrid stroke="var(--line)" vertical={false} />
            <XAxis dataKey="month" tick={{ fontSize: 11 }} minTickGap={24} />
            <YAxis tick={{ fontSize: 11 }} width={32} allowDecimals={false} />
            <Tooltip />
            <Bar
              dataKey="activeModerators"
              name="Moderators"
              fill="var(--brand)"
              radius={[2, 2, 0, 0]}
            />
          </BarChart>
        </ChartCard>

        <ChartCard
          title="Withdrawal requests"
          subtitle="By outcome, per month requested"
          rows={rows}
          columns={[
            { label: 'Approved', value: (m) => m.withdrawalRequests.approved },
            { label: 'Declined', value: (m) => m.withdrawalRequests.declined },
          ]}
        >
          <BarChart
            data={rows.map((m) => ({
              month: m.month,
              approved: m.withdrawalRequests.approved,
              declined: m.withdrawalRequests.declined,
            }))}
          >
            <CartesianGrid stroke="var(--line)" vertical={false} />
            <XAxis dataKey="month" tick={{ fontSize: 11 }} minTickGap={24} />
            <YAxis tick={{ fontSize: 11 }} width={32} allowDecimals={false} />
            <Tooltip />
            <Legend />
            <Bar dataKey="approved" name="Approved" stackId="w" fill="var(--brand)" />
            <Bar dataKey="declined" name="Declined" stackId="w" fill="var(--accent)" />
          </BarChart>
        </ChartCard>
      </div>

      <section id="roster" aria-labelledby="roster-h" className="card p-5">
        <h2 id="roster-h" className="text-lg">
          Moderators on OSF ({data.moderators.length})
        </h2>
        <p className="text-muted text-sm">
          PsyArXiv's current OSF moderator roster. OSF doesn't share email addresses, so adding one
          here asks for the address they'll sign in with.
        </p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-line text-muted border-b text-xs">
                <th scope="col" className="py-2 pr-3 font-medium">
                  Name
                </th>
                <th scope="col" className="py-2 pr-3 font-medium">
                  Role on OSF
                </th>
                <th scope="col" className="py-2 pr-3 font-medium">
                  OSF account
                </th>
                <th scope="col" className="py-2 pr-3 font-medium">
                  ORCID
                </th>
                <th scope="col" className="py-2 font-medium">
                  <span className="sr-only">Account here</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {data.moderators.map((m) => (
                <tr key={m.id} className="border-line border-b">
                  <td className="py-2 pr-3">
                    <a
                      className="link"
                      href={`https://osf.io/${m.id}/`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {m.name}
                    </a>
                  </td>
                  <td className="text-ink-soft py-2 pr-3 capitalize">{m.group}</td>
                  <td className="text-ink-soft py-2 pr-3">
                    {m.registered ? timeAgo(m.registered) : '—'}
                  </td>
                  <td className="py-2 pr-3 font-mono text-xs">{m.orcid ?? '—'}</td>
                  <td className="py-2 text-right">
                    {m.accountRole ? (
                      <span className="badge border-emerald-300 bg-emerald-50 text-emerald-900 capitalize">
                        {m.accountRole} here
                      </span>
                    ) : (
                      <Link
                        className="btn btn-secondary btn-sm"
                        to={`/admin/people?name=${encodeURIComponent(m.name)}&role=${m.group === 'admin' ? 'admin' : 'moderator'}`}
                      >
                        Add as {m.group === 'admin' ? 'admin' : 'moderator'}
                      </Link>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="provider-h" className="card p-5">
        <h2 id="provider-h" className="text-lg">
          PsyArXiv's settings on OSF
        </h2>
        <dl className="mt-3 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[12rem_1fr]">
          {(
            [
              ['Name', p['name']],
              ['Description', stripHtml(p['description'])],
              ['Support email', p['email_support']],
              ['Review workflow', p['reviews_workflow']],
              [
                'Moderator comments',
                p['reviews_comments_private'] ? 'Private to moderators' : 'Visible to authors',
              ],
              [
                'Commenter identity',
                p['reviews_comments_anonymous'] ? 'Anonymous to authors' : 'Named',
              ],
              ['Accepting submissions', p['allow_submissions'] === false ? 'No' : 'Yes'],
              ['Domain', p['domain']],
              ['Advisory board', stripHtml(p['advisory_board'])],
              ['Footer links', stripHtml(p['footer_links'])],
            ] as [string, unknown][]
          )
            .filter(([, v]) => v != null && v !== '')
            .map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted">{k}</dt>
                <dd className="text-ink-soft">{String(v)}</dd>
              </div>
            ))}
        </dl>
      </section>
    </div>
  )
}

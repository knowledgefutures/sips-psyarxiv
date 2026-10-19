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

import {
  AdminFrame,
  Card,
  Section,
  Stat,
  StatGrid,
  Table,
  TBODY,
  TD,
  TH,
  THEAD_ROW,
} from '~/components/admin/AdminNav'
import { formatHours, recentMedianHours, useOsfImport, type OsfMonth } from '~/components/admin/osf'
import { Badge, Segmented } from '~/components/moderation/frame'
import { Empty, ErrorNote, formatDate, Loading, timeAgo } from '~/components/ui'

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
    <Card title={title}>
      {subtitle ? <p className="text-muted -mt-2 text-sm">{subtitle}</p> : null}
      <div className="mt-4 h-64" aria-hidden="true">
        <ResponsiveContainer width="100%" height="100%">
          {children}
        </ResponsiveContainer>
      </div>
      <details className="mt-3 text-sm">
        <summary className="btn-link cursor-pointer">Show as a table</summary>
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
    </Card>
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
        <Loading label="Loading the OSF import" variant="block" />
      ) : error || !data ? (
        <ErrorNote error={error ?? 'No data'} />
      ) : !data.summary ? (
        <Empty title="Not imported yet">
          The OSF import hasn't been loaded into this database yet.
        </Empty>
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
        Imported {data.importedAt ? formatDate(data.importedAt, true) : '–'} from the OSF API with a
        PsyArXiv admin key. Running the import again refreshes the figures below.
      </p>

      <StatGrid>
        <Stat
          label="Preprints"
          value={n(s.catalog)}
          hint={`${n(s.publishedWorks)} published · ${n(s.withdrawnWorks)} withdrawn · ${n(s.publicVersions)} versions`}
        />
        <Stat
          label="Review actions"
          value={n(s.reviewActions)}
          hint="Submissions, acceptances, rejections, and withdrawals since 2018, with the moderator's message"
        />
        <Stat
          label="Rejected submissions"
          value={n(s.historySubmissions.rejected)}
          hint={
            <Link className="link" to="/moderation/history">
              Browse the decision history ({s.historySubmissions.pending} still pending on OSF)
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
              Add them to this site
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
              Now the message set, ordered by use
            </Link>
          }
        />
      </StatGrid>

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
            {n(fileDone)} of {n(fileTotal)} versions imported. Preprints posted before 2025 kept
            earlier manuscripts as file revisions. The import is expected to finish early Monday
            morning, after which they will appear on each preprint.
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
            The OSF API does not provide preprint metrics. An export has been requested from COS;
            counts will appear on preprint pages and here once it is received.
          </p>
        </div>
      </section>

      <div>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-2xl">Moderation on OSF, month by month</h2>
            <p className="text-muted mt-1 text-sm">
              Median time to decision over the last 12 months:{' '}
              <strong className="text-ink">{formatHours(recentMedianHours(data.monthly))}</strong>{' '}
              (target 24–72 h).
            </p>
          </div>
          <Segmented
            label="Range"
            value={range}
            onChange={setRange}
            options={RANGES.map((r) => ({ key: r.key, label: r.label }))}
          />
        </div>
      </div>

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

      <Section
        className="scroll-mt-24"
        title={`Moderators on OSF (${data.moderators.length})`}
        hint="PsyArXiv's current OSF moderator roster. OSF does not share email addresses, so adding a moderator here asks for the address they will sign in with."
      >
        <div id="roster" />
        <Table caption="Moderators on OSF">
          <thead>
            <tr className={THEAD_ROW}>
              <th scope="col" className={TH}>
                Name
              </th>
              <th scope="col" className={TH}>
                Role on OSF
              </th>
              <th scope="col" className={TH}>
                OSF account
              </th>
              <th scope="col" className={TH}>
                ORCID
              </th>
              <th scope="col" className={`${TH} text-right`}>
                <span className="sr-only">Account here</span>
              </th>
            </tr>
          </thead>
          <tbody className={TBODY}>
            {data.moderators.map((m) => (
              <tr key={m.id}>
                <td className={TD}>
                  <a
                    className="link"
                    href={`https://osf.io/${m.id}/`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {m.name}
                  </a>
                </td>
                <td className={`${TD} text-ink-soft capitalize`}>{m.group}</td>
                <td className={`${TD} text-ink-soft`}>
                  {m.registered ? timeAgo(m.registered) : '–'}
                </td>
                <td className={`${TD} font-mono text-xs`}>{m.orcid ?? '–'}</td>
                <td className={`${TD} text-right`}>
                  {m.accountRole ? (
                    <Badge tone="success">
                      <span className="capitalize">{m.accountRole}</span> here
                    </Badge>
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
        </Table>
      </Section>

      <Card title="PsyArXiv's settings on OSF">
        <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-[12rem_1fr]">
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
      </Card>
    </div>
  )
}

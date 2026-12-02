/**
 * The OSF import: what came over from OSF (tools/osf/build.mjs), PsyArXiv's moderation history
 * as monthly statistics, the moderator roster to invite, and the provider settings. Two parts of
 * the import are still arriving: file revision history (the scrape finishes Monday morning) and
 * view/download counts (scraped per version, `tools/osf/scrape.mjs metrics`).
 */
import { useQueryClient } from '@tanstack/react-query'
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
import {
  formatHours,
  recentMedianHours,
  useOsfImport,
  type OsfImport,
  type OsfMonth,
} from '~/components/admin/osf'
import { OsfClaims } from '~/components/admin/OsfClaims'
import { Badge } from '~/components/moderation/frame'
import { Empty, ErrorNote, formatDate, Loading, timeAgo } from '~/components/ui'
import { apiPost } from '~/lib/api-client'
import { formatNumber, useStats } from '~/lib/catalog'
import { formatBytes } from '~/lib/catalog'

const n = (v: number | null | undefined) => (v ?? 0).toLocaleString('en')

/** The rolling sync from OSF (src/worker/osf-sync.ts): how far it has got and what it brought. */
function SyncCard({ sync: s }: { sync: NonNullable<OsfImport['sync']> }) {
  const since = formatDate(s.since.slice(0, 19).replace('T', ' '), true)
  return (
    <div className={`card p-5 ${s.caughtUpAt ? '' : 'border-dashed'}`}>
      <div className="text-muted text-xs font-semibold tracking-wide uppercase">
        {s.caughtUpAt ? 'Up to date' : 'Catching up'}
      </div>
      <h3 className="mt-1 text-lg">Changes on OSF</h3>
      <p className="text-ink-soft mt-1 text-sm">
        {!s.enabled
          ? 'The sync is switched off (OSF_SYNC).'
          : s.pausedUntil
            ? `Paused by OSF's rate limit until ${new Date(s.pausedUntil).toLocaleTimeString()}.`
            : s.caughtUpAt
              ? `Everything OSF changed up to ${since} is here; checked ${timeAgo(s.lastRunAt)}.`
              : `In up to ${since}; a batch each minute.`}{' '}
        Since the import: {n(s.totals.newWorks)} new preprints, {n(s.totals.newVersions)} new
        versions, {n(s.totals.withdrawn)} withdrawn, {n(s.totals.works)} updated in all.
      </p>
      {s.lastError ? <p className="text-accent-700 mt-2 text-sm">{s.lastError}</p> : null}
      {s.failed.length ? (
        <details className="mt-2 text-sm">
          <summary className="text-accent-700 cursor-pointer">
            {n(s.failed.length)} passed over; they come in again when they next change on OSF
          </summary>
          <ul className="text-ink-soft mt-1 space-y-0.5 text-xs">
            {s.failed.map((f) => (
              <li key={`${f.id}-${f.at}`}>
                {f.id}: {f.error}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {s.recent.length ? (
        <p className="text-muted mt-2 text-xs">
          Latest:{' '}
          {[...s.recent]
            .reverse()
            .slice(0, 6)
            .map((id, i) => (
              <span key={id}>
                {i ? ', ' : ''}
                <Link className="link" to={`/preprint/${id}`}>
                  {id}
                </Link>
              </span>
            ))}
        </p>
      ) : null}
    </div>
  )
}

/**
 * OSF's view and download counts: how many imported versions have them so far, and when they
 * were taken. Read from the public stats, which the cron recomputes every 15 minutes.
 */
function OsfUsageCard() {
  const { data } = useStats()
  const o = data?.usage?.osf
  return (
    <div
      className={`card p-5 ${o && o.countedVersions >= o.importedVersions ? '' : 'border-dashed'}`}
    >
      <div className="text-muted text-xs font-semibold tracking-wide uppercase">
        {o && o.countedVersions >= o.importedVersions ? 'Imported' : 'Still arriving'}
      </div>
      <h3 className="mt-1 text-lg">Views and downloads</h3>
      <p className="text-ink-soft mt-1 text-sm">
        {o
          ? `OSF's counts for ${formatNumber(o.countedVersions)} of ${formatNumber(o.importedVersions)} imported versions, taken up to ${formatDate(o.capturedAt)}: ${formatNumber(o.views)} views, ${formatNumber(o.downloads)} downloads. `
          : 'Being collected from OSF, one version at a time. '}
        Preprint pages and{' '}
        <Link to="/stats" className="link">
          Statistics
        </Link>{' '}
        show them added to this site&apos;s own counts. A final collection after the move gives
        OSF&apos;s last numbers.
      </p>
    </div>
  )
}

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
  unit,
  columns,
  children,
}: {
  title: string
  subtitle?: string
  rows: OsfMonth[]
  unit: 'week' | 'month'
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
                  {unit === 'week' ? 'Week of' : 'Month'}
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

const RANGES: { key: string; label: string; days?: number }[] = [
  { key: '30d', label: 'Last 30 days', days: 30 },
  { key: '90d', label: 'Last 90 days', days: 90 },
  { key: '6m', label: 'Last 6 months', days: 183 },
  { key: 'ytd', label: 'Year to date' },
  { key: '1y', label: 'Last 12 months', days: 365 },
  { key: '2y', label: 'Last 2 years', days: 730 },
  { key: '5y', label: 'Last 5 years', days: 1826 },
  { key: 'all', label: 'Since 2018' },
  { key: 'custom', label: 'Custom range' },
]

const isoDay = (d: Date) => d.toISOString().slice(0, 10)
const daysAgo = (n: number) => isoDay(new Date(Date.now() - n * 86_400_000))

/** The dates a range covers; null means open-ended. */
function rangeDates(
  key: string,
  from: string,
  to: string,
): { start: string | null; end: string | null } {
  if (key === 'custom') return { start: from || null, end: to || null }
  if (key === 'ytd') return { start: `${new Date().getUTCFullYear()}-01-01`, end: null }
  const days = RANGES.find((r) => r.key === key)?.days
  return { start: days ? daysAgo(days) : null, end: null }
}

/**
 * The rows for a range: weekly when it spans about six months or less, monthly otherwise. A
 * week is labeled by its Monday and kept when any of its days falls in the range.
 */
function rowsFor(data: OsfImport, start: string | null, end: string | null) {
  const span =
    (Date.parse(end ?? isoDay(new Date())) - Date.parse(start ?? '2018-01-01')) / 86_400_000
  const weekly = span <= 200 && (data.weekly?.length ?? 0) > 0
  const series = (weekly ? data.weekly! : data.monthly).map((m) => ({
    ...m,
    month: m.month ?? m.period ?? '',
  }))
  const lo = start
    ? weekly
      ? isoDay(new Date(Date.parse(start) - 6 * 86_400_000))
      : start.slice(0, 7)
    : null
  const hi = end ? (weekly ? end : end.slice(0, 7)) : null
  return {
    unit: weekly ? ('week' as const) : ('month' as const),
    rows: series.filter((m) => (!lo || m.month >= lo) && (!hi || m.month <= hi)),
  }
}

export default function OsfImportPage() {
  const { data, isLoading, error } = useOsfImport()

  return (
    <AdminFrame title="OSF migration">
      {isLoading ? (
        <Loading label="Loading the OSF import" variant="block" />
      ) : error || !data ? (
        <ErrorNote error={error ?? 'No data'} />
      ) : !data.summary ? (
        <Empty title="Not imported yet">
          The OSF import hasn't been loaded into this database yet.
        </Empty>
      ) : (
        <OsfBody data={data} />
      )}
      <div className="mt-8">
        <OsfClaims />
      </div>
    </AdminFrame>
  )
}

function OsfBody({ data }: { data: OsfImport }) {
  const s = data.summary!
  const qc = useQueryClient()
  const [range, setRange] = useState('2y')
  const [today] = useState(() => isoDay(new Date()))
  const [from, setFrom] = useState(() => daysAgo(365))
  const [to, setTo] = useState(today)
  const { start, end } = rangeDates(range, from, to)
  const { rows, unit } = rowsFor(data, start, end)
  const cp = {
    total: data.copies?.total ?? 0,
    done: data.copies?.done ?? 0,
    currentTotal: data.copies?.currentTotal ?? 0,
    currentDone: data.copies?.currentDone ?? 0,
    gone: data.copies?.gone ?? 0,
    failed: data.copies?.failed ?? 0,
    bytes: data.copies?.bytes ?? 0,
    enabled: data.copies?.enabled ?? false,
    manualPause: data.copies?.manualPause ?? false,
    pausedUntil: data.copies?.pausedUntil ?? null,
    runs: data.copies?.runs ?? [],
    errors: data.copies?.errors ?? [],
  }
  const copyAction = async (path: string, body: Record<string, unknown>) => {
    await apiPost(`/api/admin/osf/copies/${path}`, body)
    void qc.invalidateQueries({ queryKey: ['admin-osf'] })
  }
  const p = data.provider ?? {}

  return (
    <div className="space-y-8">
      <p className="text-muted text-sm">
        Imported {data.importedAt ? formatDate(data.importedAt, true) : '–'}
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
            <Link className="link" to="/staff/decisions">
              Browse the decision history ({s.historySubmissions.pending} still pending on OSF)
            </Link>
          }
        />
        <Stat
          label="Withdrawal requests"
          value={n(s.withdrawalRequests)}
          hint={
            <Link className="link" to="/staff/withdrawals?source=osf">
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
            <Link className="link" to="/staff/messages">
              Now the message templates, ordered by use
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
          <h3 className="mt-1 text-lg">Manuscript copies</h3>
          <p className="text-ink-soft mt-1 text-sm">
            {n(cp.done)} of {n(cp.total)} files copied from OSF to PsyArXiv storage
            {cp.bytes ? ` (${formatBytes(cp.bytes)})` : ''}, current files first:{' '}
            {n(cp.currentDone)} of {n(cp.currentTotal)}.{' '}
            {!cp.enabled
              ? 'Copying is switched off (MIRROR_FILES).'
              : cp.manualPause
                ? 'Paused by an admin.'
                : cp.pausedUntil
                  ? `Paused by OSF's rate limit until ${new Date(cp.pausedUntil).toLocaleTimeString()}.`
                  : 'A batch is copied each minute.'}
            {cp.gone || cp.failed ? ` ${n(cp.gone)} no longer on OSF, ${n(cp.failed)} failed.` : ''}
          </p>
          <div
            className="bg-brand-50 mt-3 h-2 overflow-hidden rounded-full"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={cp.total}
            aria-valuenow={cp.done}
            aria-label="Manuscript files copied"
          >
            <div
              className="bg-brand-500 h-full"
              style={{ width: `${cp.total ? Math.min(100, (cp.done / cp.total) * 100) : 0}%` }}
            />
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => copyAction('pause', { paused: !cp.manualPause })}
            >
              {cp.manualPause ? 'Resume copying' : 'Pause copying'}
            </button>
            {cp.failed ? (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => copyAction('retry', { status: 'failed' })}
              >
                Retry {n(cp.failed)} failed
              </button>
            ) : null}
            {cp.gone ? (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => copyAction('retry', { status: 'gone' })}
              >
                Retry {n(cp.gone)} not found
              </button>
            ) : null}
          </div>
          {cp.runs.length ? (
            <details className="mt-3 text-sm">
              <summary className="btn-link cursor-pointer">Recent runs and errors</summary>
              <table className="mt-2 w-full text-left text-xs tabular-nums">
                <caption className="sr-only">Recent copy runs</caption>
                <thead>
                  <tr className="border-line text-muted border-b">
                    <th scope="col" className="py-1 pr-2 font-medium">
                      Started
                    </th>
                    <th scope="col" className="py-1 pr-2 font-medium">
                      Copied
                    </th>
                    <th scope="col" className="py-1 pr-2 font-medium">
                      Size
                    </th>
                    <th scope="col" className="py-1 pr-2 font-medium">
                      Retry, not found
                    </th>
                    <th scope="col" className="py-1 font-medium">
                      Note
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {cp.runs.map((r) => (
                    <tr key={r.startedAt} className="border-line border-b">
                      <td className="py-1 pr-2">{timeAgo(r.startedAt)}</td>
                      <td className="py-1 pr-2">{r.copied}</td>
                      <td className="py-1 pr-2">{r.bytes ? formatBytes(r.bytes) : '–'}</td>
                      <td className="py-1 pr-2">
                        {r.retried}, {r.gone}
                      </td>
                      <td className="py-1">{r.throttled ? `Throttled; ${r.note ?? ''}` : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {cp.errors.length ? (
                <ul className="text-ink-soft mt-2 space-y-0.5 text-xs">
                  {cp.errors.map((e) => (
                    <li key={`${e.status}-${e.error}`}>
                      {n(e.n)} {e.status}: {e.error}
                    </li>
                  ))}
                </ul>
              ) : null}
            </details>
          ) : null}
        </div>
        {data.sync ? <SyncCard sync={data.sync} /> : null}
        <OsfUsageCard />
      </section>

      <div>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-2xl">
              Moderation on OSF, {unit === 'week' ? 'week by week' : 'month by month'}
            </h2>
            <p className="text-muted mt-1 text-sm">
              Median time to decision over the last 12 months:{' '}
              <strong className="text-ink">{formatHours(recentMedianHours(data.monthly))}</strong>{' '}
              (target 24–72 h).
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label htmlFor="osf-range" className="label">
                Range
              </label>
              <select
                id="osf-range"
                className="input w-auto"
                value={range}
                onChange={(e) => setRange(e.target.value)}
              >
                {RANGES.map((r) => (
                  <option key={r.key} value={r.key}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>
            {range === 'custom' ? (
              <>
                <div>
                  <label htmlFor="osf-from" className="label">
                    From
                  </label>
                  <input
                    id="osf-from"
                    type="date"
                    className="input w-auto"
                    min="2018-01-01"
                    max={to}
                    value={from}
                    onChange={(e) => setFrom(e.target.value)}
                  />
                </div>
                <div>
                  <label htmlFor="osf-to" className="label">
                    To
                  </label>
                  <input
                    id="osf-to"
                    type="date"
                    className="input w-auto"
                    min={from}
                    max={today}
                    value={to}
                    onChange={(e) => setTo(e.target.value)}
                  />
                </div>
              </>
            ) : null}
          </div>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title="Submissions and decisions"
          subtitle={`Submitted, accepted, and rejected per ${unit}`}
          rows={rows}
          unit={unit}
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
          unit={unit}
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
          subtitle={`People who accepted or rejected a submission that ${unit}`}
          rows={rows}
          unit={unit}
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
          subtitle={`By outcome, per ${unit} requested`}
          rows={rows}
          unit={unit}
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
                      to={`/staff/people?name=${encodeURIComponent(m.name)}&role=${m.group === 'admin' ? 'admin' : 'moderator'}`}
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

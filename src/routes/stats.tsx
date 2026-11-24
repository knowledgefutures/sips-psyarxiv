import { Link } from 'react-router'
/** Public catalog statistics from /api/v1/stats, with the numbers as tables for screen readers. */
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

import { PageLoading, StatusPage } from '~/components/public/states'
import { formatDate, Page, PageHeader } from '~/components/ui'
import { formatNumber, useStats, type UsageStats } from '~/lib/catalog'

function Tile({ value, label, hint }: { value: string; label: string; hint?: string }) {
  return (
    <div className="card p-4 sm:p-5">
      <div className="text-brand-700 font-serif text-2xl tabular-nums sm:text-3xl">{value}</div>
      <div className="text-ink mt-1 text-sm font-medium">{label}</div>
      {hint ? <div className="text-muted text-xs">{hint}</div> : null}
    </div>
  )
}

function DataTable({
  caption,
  rows,
  head,
}: {
  caption: string
  head: [string, string]
  rows: [string, number][]
}) {
  return (
    <details className="mt-3 text-sm">
      <summary className="text-brand-600 cursor-pointer text-xs">Show as a table</summary>
      <table className="mt-2 w-full max-w-md text-left">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-line text-muted border-b text-xs">
            <th scope="col" className="py-1">
              {head[0]}
            </th>
            <th scope="col" className="py-1 text-right">
              {head[1]}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([k, v]) => (
            <tr key={k} className="border-line/60 border-b">
              <td className="py-1">{k}</td>
              <td className="py-1 text-right tabular-nums">{formatNumber(v)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  )
}

/**
 * Views and downloads: OSF's counts (all-time per version, to the last snapshot) plus this
 * site's since it started counting, and the most downloaded preprints.
 */
function Usage({ u }: { u: UsageStats | undefined }) {
  if (!u || (!u.osf && !u.site.since)) {
    return (
      <section
        className="card border-line bg-paper border-dashed p-5 lg:col-span-2"
        aria-labelledby="usage"
      >
        <h2 id="usage" className="text-lg">
          Views and downloads
        </h2>
        <p className="text-ink-soft mt-2 text-sm">
          The counts from OSF are being collected. They will appear here, per preprint, shortly.
        </p>
      </section>
    )
  }
  const partial = u.osf && u.osf.countedVersions < u.osf.importedVersions
  return (
    <section className="card p-5 lg:col-span-2" aria-labelledby="usage">
      <h2 id="usage" className="text-lg">
        Views and downloads
      </h2>
      <div className="mt-3 grid grid-cols-2 gap-4 sm:max-w-md">
        <div>
          <div className="text-brand-700 font-serif text-2xl tabular-nums">
            {formatNumber(u.views)}
          </div>
          <div className="text-muted text-xs">Views</div>
        </div>
        <div>
          <div className="text-brand-700 font-serif text-2xl tabular-nums">
            {formatNumber(u.downloads)}
          </div>
          <div className="text-muted text-xs">Downloads</div>
        </div>
      </div>
      <ul className="text-ink-soft mt-3 space-y-1 text-sm">
        {u.osf ? (
          <li>
            On OSF, counted to {formatDate(u.osf.capturedAt)}: {formatNumber(u.osf.views)} views and{' '}
            {formatNumber(u.osf.downloads)} downloads.
            {partial
              ? ` Collected so far for ${formatNumber(u.osf.countedVersions)} of ${formatNumber(u.osf.importedVersions)} versions, newest first.`
              : ''}
          </li>
        ) : null}
        {u.site.since ? (
          <li>
            On this site, since {formatDate(u.site.since)}: {formatNumber(u.site.views)} views and{' '}
            {formatNumber(u.site.downloads + u.site.reads)} downloads ({formatNumber(u.site.reads)}{' '}
            of them read in the page).
          </li>
        ) : null}
      </ul>
      <p className="text-muted mt-2 text-xs">
        OSF reports a total for each version, with no breakdown by month; OSF&apos;s counts stop
        when PsyArXiv moves here, and this site&apos;s continue from there.
      </p>
      {u.mostDownloaded.length ? (
        <table className="mt-4 w-full text-sm">
          <caption className="text-ink mb-1 text-left font-sans text-sm font-semibold">
            Most downloaded
          </caption>
          <thead>
            <tr className="border-line text-muted border-b text-xs">
              <th scope="col" className="py-1 text-left font-normal">
                Preprint
              </th>
              <th scope="col" className="py-1 text-right font-normal">
                Views
              </th>
              <th scope="col" className="py-1 text-right font-normal">
                Downloads
              </th>
            </tr>
          </thead>
          <tbody>
            {u.mostDownloaded.map((p) => (
              <tr key={p.id} className="border-line border-b last:border-0">
                <td className="py-1.5 pr-3">
                  <Link to={`/preprint/${p.id}`} className="link">
                    {p.title}
                  </Link>
                </td>
                <td className="py-1.5 text-right tabular-nums">{formatNumber(p.views)}</td>
                <td className="py-1.5 text-right tabular-nums">{formatNumber(p.downloads)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {u.monthly.length ? (
        <DataTable
          caption="Views on this site per month"
          head={['Month', 'Views']}
          rows={u.monthly.map((m) => [m.month, m.views])}
        />
      ) : null}
    </section>
  )
}

export default function StatsPage() {
  const { data: s, error, isLoading } = useStats()
  if (isLoading) return <PageLoading label="Loading statistics" variant="block" />
  if (error || !s) return <StatusPage title="Statistics could not be loaded" error={error} />
  const t = s.totals
  const pct = (n: number) => `${Math.round((n / Math.max(1, t.published)) * 100)}%`
  const monthly = s.monthly.slice(-60)

  return (
    <Page>
      <PageHeader
        title="Catalog statistics"
        subtitle={`The public catalog, counted by the date each preprint's first version was posted. Covers ${formatDate(t.firstPosted)} to ${formatDate(t.lastPosted)}.`}
      />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Tile value={formatNumber(t.published)} label="Published preprints" />
        <Tile value={formatNumber(t.authors)} label="Authors" />
        <Tile
          value={formatNumber(t.withData)}
          label="With open data"
          hint={`${pct(t.withData)} of published`}
        />
        <Tile
          value={formatNumber(t.withPrereg)}
          label="Preregistered"
          hint={`${pct(t.withPrereg)} of published`}
        />
        <Tile
          value={formatNumber(t.withPublicationDoi)}
          label="Later published in a journal"
          hint="With a journal article DOI"
        />
        <Tile value={formatNumber(t.withdrawn)} label="Withdrawn" hint="Records retained" />
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <section className="card p-5" aria-labelledby="by-year">
          <h2 id="by-year" className="text-lg">
            Preprints per year
          </h2>
          <p className="text-muted text-xs">By year first posted.</p>
          <div className="mt-4 h-64" aria-hidden="true">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={s.byYear}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
                <XAxis dataKey="year" tick={{ fontSize: 12, fill: 'var(--muted)' }} />
                <YAxis tick={{ fontSize: 12, fill: 'var(--muted)' }} width={48} />
                <Tooltip formatter={(v) => formatNumber(Number(v))} />
                <Bar dataKey="count" name="Preprints" fill="var(--brand)" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <DataTable
            caption="Preprints per year"
            head={['Year', 'Preprints']}
            rows={s.byYear.map((y) => [String(y.year), y.count])}
          />
        </section>

        <section className="card p-5" aria-labelledby="monthly">
          <h2 id="monthly" className="text-lg">
            Monthly, last five years
          </h2>
          <p className="text-muted text-xs">New preprints per month.</p>
          <div className="mt-4 h-64" aria-hidden="true">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={monthly}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
                <XAxis
                  dataKey="month"
                  tick={{ fontSize: 11, fill: 'var(--muted)' }}
                  minTickGap={24}
                />
                <YAxis tick={{ fontSize: 12, fill: 'var(--muted)' }} width={48} />
                <Tooltip formatter={(v) => formatNumber(Number(v))} />
                <Line
                  dataKey="count"
                  name="Preprints"
                  stroke="var(--accent)"
                  strokeWidth={2}
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <DataTable
            caption="Preprints per month"
            head={['Month', 'Preprints']}
            rows={monthly.map((m) => [m.month, m.count])}
          />
        </section>

        <section className="card p-5" aria-labelledby="top-subjects">
          <h2 id="top-subjects" className="text-lg">
            Largest subject areas
          </h2>
          <ul className="mt-3 space-y-1.5">
            {s.topSubjects.map((x) => {
              const max = s.topSubjects[0]?.count ?? 1
              return (
                <li key={x.id} className="text-sm">
                  <div className="flex justify-between gap-2">
                    <Link to={`/subjects/${x.id}`} className="text-ink hover:text-brand-700">
                      {x.name}
                    </Link>
                    <span className="text-muted tabular-nums">{formatNumber(x.count)}</span>
                  </div>
                  <div className="bg-brand-50 mt-0.5 h-1.5 rounded-full" aria-hidden="true">
                    <div
                      className="bg-brand-400 h-full rounded-full"
                      style={{ width: `${(x.count / max) * 100}%` }}
                    />
                  </div>
                </li>
              )
            })}
          </ul>
        </section>

        <section className="card p-5" aria-labelledby="licenses">
          <h2 id="licenses" className="text-lg">
            Licenses
          </h2>
          <table className="mt-3 w-full text-sm">
            <caption className="sr-only">Published preprints by license</caption>
            <tbody>
              {s.licenses.map((l) => (
                <tr key={l.id} className="border-line border-b last:border-0">
                  <th scope="row" className="py-2 text-left font-normal">
                    {l.name}
                  </th>
                  <td className="py-2 text-right tabular-nums">{formatNumber(l.count)}</td>
                  <td className="text-muted w-16 py-2 text-right tabular-nums">{pct(l.count)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <Usage u={s.usage} />
      </div>
      <p className="text-muted mt-6 text-xs">
        These figures come from{' '}
        <a className="link" href="/api/v1/stats">
          /api/v1/stats
        </a>
        .
      </p>
    </Page>
  )
}

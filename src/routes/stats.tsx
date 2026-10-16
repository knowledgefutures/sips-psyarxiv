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

import { Link } from 'react-router'

import { ErrorNote, formatDate, Loading, PageHeader } from '~/components/ui'
import { formatNumber, useStats } from '~/lib/catalog'

function Tile({ value, label, hint }: { value: string; label: string; hint?: string }) {
  return (
    <div className="card px-5 py-4">
      <div className="font-serif text-3xl text-brand-700 tabular-nums">{value}</div>
      <div className="mt-1 text-sm font-medium text-ink">{label}</div>
      {hint ? <div className="text-xs text-muted">{hint}</div> : null}
    </div>
  )
}

function DataTable({ caption, rows, head }: { caption: string; head: [string, string]; rows: [string, number][] }) {
  return (
    <details className="mt-3 text-sm">
      <summary className="cursor-pointer text-xs text-brand-600">Show as a table</summary>
      <table className="mt-2 w-full max-w-md text-left">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-line text-xs text-muted">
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
            <tr key={k} className="border-b border-line/60">
              <td className="py-1">{k}</td>
              <td className="py-1 text-right tabular-nums">{formatNumber(v)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  )
}

export default function StatsPage() {
  const { data: s, error, isLoading } = useStats()
  if (isLoading) return <Loading />
  if (error || !s)
    return (
      <div className="page py-8">
        <ErrorNote error={error} />
      </div>
    )
  const t = s.totals
  const pct = (n: number) => `${Math.round((n / Math.max(1, t.published)) * 100)}%`
  const monthly = s.monthly.slice(-60)

  return (
    <div className="page py-8">
      <PageHeader
        title="PsyArXiv in numbers"
        subtitle={`The public catalog, counted by the date each preprint's first version was posted. Covers ${formatDate(t.firstPosted)} to ${formatDate(t.lastPosted)}.`}
      />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Tile value={formatNumber(t.published)} label="Published preprints" />
        <Tile value={formatNumber(t.authors)} label="Authors" />
        <Tile value={formatNumber(t.withData)} label="With open data" hint={`${pct(t.withData)} of published`} />
        <Tile value={formatNumber(t.withPrereg)} label="Preregistered" hint={`${pct(t.withPrereg)} of published`} />
        <Tile value={formatNumber(t.withPublicationDoi)} label="Later published in a journal" hint="With a publication DOI" />
        <Tile value={formatNumber(t.withdrawn)} label="Withdrawn" hint="Tombstones kept" />
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <section className="card p-5" aria-labelledby="by-year">
          <h2 id="by-year" className="text-lg">
            Preprints per year
          </h2>
          <p className="text-xs text-muted">By year first posted.</p>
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
          <DataTable caption="Preprints per year" head={['Year', 'Preprints']} rows={s.byYear.map((y) => [String(y.year), y.count])} />
        </section>

        <section className="card p-5" aria-labelledby="monthly">
          <h2 id="monthly" className="text-lg">
            Monthly, last five years
          </h2>
          <p className="text-xs text-muted">New preprints per month.</p>
          <div className="mt-4 h-64" aria-hidden="true">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={monthly}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: 'var(--muted)' }} minTickGap={24} />
                <YAxis tick={{ fontSize: 12, fill: 'var(--muted)' }} width={48} />
                <Tooltip formatter={(v) => formatNumber(Number(v))} />
                <Line dataKey="count" name="Preprints" stroke="var(--accent)" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <DataTable caption="Preprints per month" head={['Month', 'Preprints']} rows={monthly.map((m) => [m.month, m.count])} />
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
                  <div className="mt-0.5 h-1.5 rounded-full bg-brand-50" aria-hidden="true">
                    <div className="h-full rounded-full bg-brand-400" style={{ width: `${(x.count / max) * 100}%` }} />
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
                <tr key={l.id} className="border-b border-line last:border-0">
                  <th scope="row" className="py-2 text-left font-normal">
                    {l.name}
                  </th>
                  <td className="py-2 text-right tabular-nums">{formatNumber(l.count)}</td>
                  <td className="w-16 py-2 text-right text-muted tabular-nums">{pct(l.count)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
      <p className="mt-6 text-xs text-muted">
        These figures come from <a className="link" href="/api/v1/stats">/api/v1/stats</a>.
      </p>
    </div>
  )
}

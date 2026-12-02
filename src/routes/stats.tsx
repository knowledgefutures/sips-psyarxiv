/**
 * Public catalog statistics from /api/v1/stats: how the catalog has grown and changed by year.
 * No rankings of preprints. Every chart has a legend or a title that names it, a hover tooltip,
 * and the same numbers as a table. Series colors are the --chart-* tokens, in order.
 */
import { useMemo, type ReactElement, type ReactNode } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from 'recharts'

import { PageLoading, StatusPage } from '~/components/public/states'
import { formatDate, Page, PageHeader } from '~/components/ui'
import {
  formatNumber,
  useStats,
  type StatementCounts,
  type Stats,
  type UsageStats,
  type YearDetail,
} from '~/lib/catalog'

const AXIS_TICK = { fontSize: 12, fill: 'var(--muted)' }
const GRID = <CartesianGrid stroke="var(--line)" vertical={false} />
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const pct = (n: number, of: number) => (of > 0 ? (n / of) * 100 : 0)
const formatPct = (v: number) => (v > 0 && v < 1 ? '<1%' : `${Math.round(v)}%`)
const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`

/** This UTC year and month, which are still under way. */
const thisMonth = () => new Date().toISOString().slice(0, 7)
const thisYear = () => new Date().getUTCFullYear()
const yearLabel = (y: number) => (y === thisYear() ? `${y} (to date)` : String(y))

// --- Pieces -------------------------------------------------------------------------------

function Legend({ items }: { items: { label: string; color: string; line?: boolean }[] }) {
  return (
    <ul className="text-ink-soft flex flex-wrap gap-x-4 gap-y-1 text-xs">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className={
              i.line ? 'inline-block h-0.5 w-3.5 rounded' : 'inline-block h-2.5 w-2.5 rounded-sm'
            }
            style={{ background: i.color }}
          />
          {i.label}
        </li>
      ))}
    </ul>
  )
}

function ChartTooltip({
  active,
  payload,
  label,
  title,
  format = (v) => formatNumber(v),
}: Partial<TooltipContentProps<number, string>> & {
  title: (label: string) => string
  format?: (v: number) => string
}) {
  if (!active || !payload?.length || label == null) return null
  return (
    <div className="border-line bg-surface rounded-md border px-3 py-2 text-xs shadow-md">
      <div className="text-ink mb-1 font-semibold">{title(String(label))}</div>
      <ul className="space-y-0.5">
        {[...payload].reverse().map((p) => (
          <li key={String(p.dataKey)} className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="inline-block h-2 w-2 rounded-full"
              style={{ background: p.color }}
            />
            <span className="text-ink-soft">{p.name}</span>
            <span className="text-ink ml-auto pl-4 font-medium tabular-nums">
              {p.value == null ? '–' : format(Number(p.value))}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Figure({
  id,
  title,
  note,
  legend,
  height = 'h-64',
  chart,
  table,
  className = '',
  children,
}: {
  id: string
  title: string
  note: ReactNode
  legend?: ReactNode
  height?: string
  chart?: ReactElement
  table: ReactNode
  className?: string
  /** In place of `chart`: small multiples, each drawn by the caller. */
  children?: ReactNode
}) {
  return (
    <section className={`card min-w-0 p-5 ${className}`} aria-labelledby={id}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id={id} className="text-lg">
          {title}
        </h2>
        {legend}
      </div>
      <p className="text-muted mt-1 max-w-3xl text-xs">{note}</p>
      {chart ? (
        <div className={`mt-4 ${height}`} aria-hidden="true">
          <ResponsiveContainer width="100%" height="100%">
            {chart}
          </ResponsiveContainer>
        </div>
      ) : null}
      {children}
      {table}
    </section>
  )
}

/** The numbers behind a chart, folded away; screen readers get it in place of the chart. */
function DataTable({
  caption,
  head,
  rows,
}: {
  caption: string
  head: string[]
  rows: (string | number)[][]
}) {
  return (
    <details className="mt-3 text-sm">
      <summary className="text-brand-600 cursor-pointer text-xs">Show as a table</summary>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full max-w-3xl text-left">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="border-line text-muted border-b text-xs">
              {head.map((h, i) => (
                <th key={h} scope="col" className={`py-1 font-normal ${i ? 'text-right' : ''}`}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={String(r[0])} className="border-line/60 border-b">
                {r.map((v, i) =>
                  i === 0 ? (
                    <th key={i} scope="row" className="py-1 font-normal">
                      {v}
                    </th>
                  ) : (
                    <td key={i} className="py-1 pl-3 text-right tabular-nums">
                      {typeof v === 'number' ? formatNumber(v) : v}
                    </td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  )
}

const percentAxis = (
  <YAxis
    tick={AXIS_TICK}
    tickLine={false}
    axisLine={false}
    width={40}
    domain={[0, 100]}
    ticks={[0, 25, 50, 75, 100]}
    tickFormatter={(v: number) => `${v}%`}
  />
)
const yearAxis = (
  <XAxis
    dataKey="year"
    tick={AXIS_TICK}
    tickLine={false}
    axisLine={{ stroke: 'var(--line)' }}
    interval="preserveStartEnd"
  />
)

// --- Figures ------------------------------------------------------------------------------

/** New preprints a month over the whole history, with a trailing twelve-month average. */
function Monthly({ s }: { s: Stats }) {
  const now = thisMonth()
  const rows = useMemo(() => {
    const done = s.monthly.filter((m) => m.month < now)
    return done.map((m, i) => ({
      month: m.month,
      count: m.count,
      average:
        i >= 11 ? Math.round(done.slice(i - 11, i + 1).reduce((a, b) => a + b.count, 0) / 12) : null,
    }))
  }, [s.monthly, now])
  return (
    <Figure
      id="monthly"
      title="New preprints per month"
      className="lg:col-span-2"
      height="h-72"
      note={`By the month each preprint was first posted, through ${rows.length ? monthLabel(rows[rows.length - 1]!.month) : '–'}. The average is over the twelve months to each month.`}
      legend={
        <Legend
          items={[
            { label: 'Per month', color: 'var(--color-brand-300)' },
            { label: '12-month average', color: 'var(--color-brand-700)', line: true },
          ]}
        />
      }
      chart={
        <ComposedChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barGap={0}>
          {GRID}
          <XAxis
            dataKey="month"
            tick={AXIS_TICK}
            tickLine={false}
            axisLine={{ stroke: 'var(--line)' }}
            tickFormatter={(m: string) => m.slice(0, 4)}
            ticks={rows.filter((r) => r.month.endsWith('-01')).map((r) => r.month)}
          />
          <YAxis
            tick={AXIS_TICK}
            tickLine={false}
            axisLine={false}
            width={44}
            allowDecimals={false}
          />
          <Tooltip
            cursor={{ fill: 'var(--color-brand-50)' }}
            content={<ChartTooltip title={monthLabel} />}
          />
          <Bar
            dataKey="count"
            name="Per month"
            fill="var(--color-brand-300)"
            radius={[2, 2, 0, 0]}
            isAnimationActive={false}
          />
          <Line
            dataKey="average"
            name="12-month average"
            stroke="var(--color-brand-700)"
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 4, stroke: 'var(--surface)', strokeWidth: 2 }}
            connectNulls={false}
            isAnimationActive={false}
          />
        </ComposedChart>
      }
      table={
        <DataTable
          caption="New preprints per year"
          head={['Year', 'Preprints']}
          rows={s.byYear.map((y) => [yearLabel(y.year), y.count])}
        />
      }
    />
  )
}

const STATEMENT = [
  { key: 'available', label: 'Yes', color: 'var(--chart-1)' },
  { key: 'no', label: 'No', color: 'var(--chart-neutral)' },
  { key: 'notApplicable', label: 'Not applicable', color: 'var(--chart-neutral-light)' },
] as const

type DetailedYear = { year: number; count: number } & YearDetail

/**
 * The years where most preprints answered the statements: OSF asked authors from 2020, and a
 * year in which few answered says little.
 */
function answeredYears(s: Stats, pick: (y: DetailedYear) => StatementCounts) {
  return (s.byYear.filter((y) => y.data) as DetailedYear[]).filter((y) => {
    const c = pick(y)
    return c.available + c.no + c.notApplicable >= y.count / 2
  })
}

function statementRows(years: DetailedYear[], pick: (y: DetailedYear) => StatementCounts) {
  return years.map((y) => {
    const c = pick(y)
    const answered = c.available + c.no + c.notApplicable
    return {
      year: y.year,
      answered,
      available: pct(c.available, answered),
      no: pct(c.no, answered),
      notApplicable: pct(c.notApplicable, answered),
    }
  })
}

function StatementChart({
  title,
  rows,
}: {
  title: string
  rows: ReturnType<typeof statementRows>
}) {
  return (
    <div>
      <h3 className="text-ink text-sm font-semibold">{title}</h3>
      <div className="mt-2 h-56" aria-hidden="true">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
            {GRID}
            {yearAxis}
            {percentAxis}
            <Tooltip
              cursor={{ fill: 'var(--color-brand-50)' }}
              content={<ChartTooltip title={(y) => `${title}, ${y}`} format={formatPct} />}
            />
            {STATEMENT.map((k, i) => (
              <Bar
                key={k.key}
                dataKey={k.key}
                name={k.label}
                stackId="s"
                fill={k.color}
                stroke="var(--surface)"
                strokeWidth={1}
                maxBarSize={36}
                radius={i === STATEMENT.length - 1 ? [3, 3, 0, 0] : 0}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}

/** Open data and preregistration, as each year's preprints answered them. */
function OpenScience({ s }: { s: Stats }) {
  const data = answeredYears(s, (y) => y.data)
  const prereg = answeredYears(s, (y) => y.prereg)
  if (!data.length && !prereg.length) return null
  const dataRows = statementRows(data, (y) => y.data)
  const preregRows = statementRows(prereg, (y) => y.prereg)
  const from = Math.min(data[0]?.year ?? Infinity, prereg[0]?.year ?? Infinity)
  return (
    <Figure
      id="open-science"
      title="Open data and preregistration"
      className="lg:col-span-2"
      note={`How each year's preprints answered the submission statements "Is the data available?" and "Was the research preregistered?", among those that answered. Most preprints posted before ${from} have no answer, so earlier years are left out.`}
      legend={<Legend items={STATEMENT.map((k) => ({ label: k.label, color: k.color }))} />}
      table={
        <DataTable
          caption="Open data and preregistration statements by year"
          head={[
            'Year',
            'Answered',
            'Data: yes',
            'Data: no',
            'Data: not applicable',
            'Preregistered: yes',
            'Preregistered: no',
            'Preregistered: not applicable',
          ]}
          rows={dataRows.map((d) => {
            const p = preregRows.find((r) => r.year === d.year)
            return [
              yearLabel(d.year),
              d.answered,
              formatPct(d.available),
              formatPct(d.no),
              formatPct(d.notApplicable),
              p ? formatPct(p.available) : '–',
              p ? formatPct(p.no) : '–',
              p ? formatPct(p.notApplicable) : '–',
            ]
          })}
        />
      }
    >
      <div className="mt-4 grid gap-6 md:grid-cols-2">
        <StatementChart title="Data available" rows={dataRows} />
        <StatementChart title="Preregistered" rows={preregRows} />
      </div>
    </Figure>
  )
}

/** Shares of each year's preprints later linked to a journal article, and revised. */
function Journal({ s }: { s: Stats }) {
  const years = s.byYear.filter((y) => y.withPublicationDoi != null) as DetailedYear[]
  if (!years.length) return null
  const rows = years.map((y) => ({
    year: y.year,
    journal: pct(y.withPublicationDoi, y.count),
  }))
  // The axis to the next 10%, ticked every 10%.
  const top = Math.max(10, Math.ceil(Math.max(...rows.map((r) => r.journal)) / 10) * 10)
  return (
    <Figure
      id="journal"
      title="Later published in a journal"
      note="Share of each year's preprints whose authors have added the journal article's DOI. Recent preprints have had less time to be published, and not every author adds the DOI."
      chart={
        <BarChart data={rows} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
          {GRID}
          {yearAxis}
          <YAxis
            tick={AXIS_TICK}
            tickLine={false}
            axisLine={false}
            width={40}
            domain={[0, top]}
            ticks={Array.from({ length: top / 10 + 1 }, (_, n) => n * 10)}
            tickFormatter={(v: number) => `${v}%`}
          />
          <Tooltip
            cursor={{ fill: 'var(--color-brand-50)' }}
            content={<ChartTooltip title={(l) => yearLabel(Number(l))} format={formatPct} />}
          />
          <Bar
            dataKey="journal"
            name="With a journal article"
            fill="var(--chart-1)"
            maxBarSize={36}
            radius={[3, 3, 0, 0]}
            isAnimationActive={false}
          />
        </BarChart>
      }
      table={
        <DataTable
          caption="Preprints later linked to a journal article, by year first posted"
          head={['Year', 'Preprints', 'With a journal article', 'Share']}
          rows={years.map((y) => [
            yearLabel(y.year),
            y.count,
            y.withPublicationDoi,
            formatPct(pct(y.withPublicationDoi, y.count)),
          ])}
        />
      }
    />
  )
}

const LICENSE_COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)']

/** Each year's preprints by license: the three most used, then the rest together. */
function Licenses({ s }: { s: Stats }) {
  const lby = s.licensesByYear
  if (!lby) return null
  const key = (id: string | null) => id ?? 'none'
  const named = lby.licenses.filter((l) => l.id).slice(0, LICENSE_COLORS.length)
  const rest = lby.licenses.filter((l) => !named.includes(l))
  const series = [
    ...named.map((l, i) => ({ key: key(l.id), label: l.name, color: LICENSE_COLORS[i]! })),
    // The rest together; named for what it is when that is only "Not recorded".
    ...(rest.length
      ? [
          {
            key: 'other',
            label: rest.length === 1 ? rest[0]!.name : 'Other',
            color: 'var(--chart-neutral)',
          },
        ]
      : []),
  ]
  const rows = lby.years.map((year, i) => {
    const total = lby.licenses.reduce((a, l) => a + (lby.counts[key(l.id)]?.[i] ?? 0), 0)
    const row: Record<string, number> = { year }
    for (const l of named) row[key(l.id)] = pct(lby.counts[key(l.id)]?.[i] ?? 0, total)
    if (rest.length)
      row['other'] = pct(
        rest.reduce((a, l) => a + (lby.counts[key(l.id)]?.[i] ?? 0), 0),
        total,
      )
    return row
  })
  return (
    <Figure
      id="licenses"
      title="Licenses"
      note={`Share of each year's preprints under each license.${rest.length > 1 ? ` Other is ${rest.map((l) => l.name).join(', ')}.` : ''}`}
      legend={<Legend items={series.map((x) => ({ label: x.label, color: x.color }))} />}
      chart={
        <BarChart data={rows} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
          {GRID}
          {yearAxis}
          {percentAxis}
          <Tooltip
            cursor={{ fill: 'var(--color-brand-50)' }}
            content={<ChartTooltip title={(l) => yearLabel(Number(l))} format={formatPct} />}
          />
          {series.map((x, i) => (
            <Bar
              key={x.key}
              dataKey={x.key}
              name={x.label}
              stackId="l"
              fill={x.color}
              stroke="var(--surface)"
              strokeWidth={1}
              maxBarSize={36}
              radius={i === series.length - 1 ? [3, 3, 0, 0] : 0}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      }
      table={
        <DataTable
          caption="Preprints by license and year first posted"
          head={['License', ...lby.years.map(String)]}
          rows={lby.licenses.map((l) => [
            l.name,
            ...lby.years.map((_, i) => lby.counts[key(l.id)]?.[i] ?? 0),
          ])}
        />
      }
    />
  )
}

/**
 * A share's shade, as the percent of --brand mixed into --surface: seven steps, closer at the
 * small end, where most subjects are. Text is --ink up to 58% (at least 4.6:1) and white from
 * 72% (at least 5.4:1); no step falls between, where neither reaches 4.5:1.
 */
const SHADES: [number, number][] = [
  [50, 85],
  [25, 72],
  [12, 58],
  [6, 44],
  [3, 30],
  [1, 18],
  [0, 8],
]
const WHITE_TEXT_FROM = 72
const shade = (share: number) => SHADES.find(([min]) => share >= min)![1]

/**
 * Subjects by year as a shaded table: each cell the share of that year's preprints filed under
 * the subject (or one beneath it). Subjects are in taxonomy order, alphabetical, not by size.
 */
function Subjects({ s }: { s: Stats }) {
  const sby = s.subjectsByYear
  if (!sby?.subjects.length) return null
  const totals = new Map(s.byYear.map((y) => [y.year, y.count]))
  return (
    <Figure
      id="subjects"
      title="Subjects by year"
      className="lg:col-span-2"
      note="Share of each year's preprints filed under each subject, or a subject beneath it. A preprint can be filed under several subjects, so a column can add up to more than 100%. Darker cells are larger shares, in steps at 1%, 3%, 6%, 12%, 25%, and 50%."
      table={
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[44rem] border-separate border-spacing-0.5 text-xs">
            <caption className="sr-only">
              Share of each year&apos;s preprints filed under each subject
            </caption>
            <thead>
              <tr className="text-muted">
                <th scope="col" className="bg-surface sticky left-0 py-1 pr-3 text-left font-normal">
                  Subject
                </th>
                {sby.years.map((y) => (
                  <th key={y} scope="col" className="px-1 py-1 text-right font-normal">
                    {y}
                  </th>
                ))}
                <th scope="col" className="py-1 pl-3 text-right font-normal">
                  Preprints
                </th>
              </tr>
            </thead>
            <tbody>
              {sby.subjects.map((x) => (
                <tr key={x.id}>
                  <th
                    scope="row"
                    className={`bg-surface sticky left-0 max-w-[16rem] py-1 pr-3 text-left ${
                      x.depth === 0 ? 'text-ink pt-3 font-semibold' : 'text-ink-soft pl-3 font-normal'
                    }`}
                  >
                    {x.name}
                  </th>
                  {sby.years.map((y, i) => {
                    const n = sby.counts[x.id]?.[i] ?? 0
                    const share = pct(n, totals.get(y) ?? 0)
                    const mix = shade(share)
                    return (
                      <td
                        key={y}
                        title={`${x.name}, ${y}: ${formatNumber(n)} preprints, ${formatPct(share)} of the year`}
                        className={`rounded-xs px-1 py-1 text-right tabular-nums ${
                          x.depth === 0 ? 'align-bottom' : ''
                        } ${mix >= WHITE_TEXT_FROM ? 'text-white' : n ? 'text-ink' : 'text-muted'}`}
                        style={{
                          background: n
                            ? `color-mix(in oklab, var(--brand) ${mix}%, var(--surface))`
                            : undefined,
                        }}
                      >
                        {n ? formatPct(share) : '–'}
                      </td>
                    )
                  })}
                  <td
                    className={`py-1 pl-3 text-right tabular-nums ${
                      x.depth === 0 ? 'text-ink align-bottom font-semibold' : 'text-ink-soft'
                    }`}
                  >
                    {formatNumber(x.count)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      }
    />
  )
}

/** Views and downloads as plain totals with their sources. No list of preprints. */
function Usage({ u }: { u: UsageStats | undefined }) {
  if (!u || (!u.osf && !u.site.since)) return null
  return (
    <section className="card p-5 lg:col-span-2" aria-labelledby="usage">
      <h2 id="usage" className="text-lg">
        Views and downloads
      </h2>
      {u.osf && u.site.since ? (
        <p className="text-ink-soft mt-2 text-sm">
          {formatNumber(u.views)} views and {formatNumber(u.downloads)} downloads in all.
        </p>
      ) : null}
      <ul className="text-ink-soft mt-2 space-y-1 text-sm">
        {u.osf ? (
          <li>
            On OSF, counted to {formatDate(u.osf.capturedAt)}: {formatNumber(u.osf.views)} views and{' '}
            {formatNumber(u.osf.downloads)} downloads.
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
        OSF reports a total for each version, with no breakdown by month. Direct links to a file,
        from Google Scholar for example, count as downloads without a view.
      </p>
    </section>
  )
}

export default function StatsPage() {
  const { data: s, error, isLoading } = useStats()
  if (isLoading) return <PageLoading label="Loading statistics" variant="block" />
  if (error || !s) return <StatusPage title="Statistics could not be loaded" error={error} />
  const t = s.totals

  return (
    <Page>
      <PageHeader
        title="Catalog statistics"
        subtitle={`Published preprints, by the date each was first posted, from ${formatDate(t.firstPosted)} to ${formatDate(t.lastPosted)}. Preprints posted on OSF are included.`}
      />
      <p className="text-ink-soft -mt-2 max-w-3xl text-sm">
        {formatNumber(t.published)} preprints by {formatNumber(t.authors)} authors.{' '}
        {formatNumber(t.withdrawn)} withdrawn preprints are not counted here; their records stay
        on the site.
      </p>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Monthly s={s} />
        <OpenScience s={s} />
        <Journal s={s} />
        <Licenses s={s} />
        <Subjects s={s} />
        <Usage u={s.usage} />
      </div>
      <p className="text-muted mt-6 text-xs">
        These figures come from{' '}
        <a className="link" href="/api/v1/stats">
          /api/v1/stats
        </a>
        , recounted at least once a day.
      </p>
    </Page>
  )
}

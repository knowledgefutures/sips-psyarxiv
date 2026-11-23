/**
 * Moderation over time on the staff overview: headline figures for the chosen range against the
 * range before it, then submissions and decisions, time to decision, and active moderators.
 * OSF's history and this site's decisions are one series (src/worker/moderation/overview.ts).
 *
 * Colours: decisions are categorical (accepted, revisions requested, rejected, declined, in that order,
 * checked for colour-blind separation); a single series takes the first of them. Every chart
 * has a legend or a title that names it, a hover tooltip, and the table below.
 */
import { useQuery } from '@tanstack/react-query'
import { ArrowDownRight, ArrowUpRight } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from 'recharts'

import { ErrorNote, Loading } from '~/components/ui'
import { apiGet } from '~/lib/api-client'
import { weightedMedian, type TrendRow, type TrendUnit } from '~/shared/overview'

const COLOR = {
  accepted: '#3b5998',
  revisions: '#d68a1e',
  rejected: '#c1272d',
  declined: '#8e44ad',
  submitted: '#384156',
} as const

const RANGES = [
  { key: '30d', label: '30 days', unit: 'day', days: 30 },
  { key: '90d', label: '90 days', unit: 'week', weeks: 13 },
  { key: '12m', label: '12 months', unit: 'week', weeks: 52 },
  { key: '3y', label: '3 years', unit: 'month', months: 36 },
  { key: 'all', label: 'Since 2018', unit: 'month' },
] as const
type RangeKey = (typeof RANGES)[number]['key']

const AXIS_TICK = { fontSize: 12, fill: 'var(--muted)' }

/**
 * The first week and month a range may be compared with. OSF kept few decisions from before
 * August 2025, and from 18 August to 14 September 2025 its moderators cleared about 12,000
 * submissions pending since as early as 2022, so a range reaching back before then has no
 * like-for-like figures to compare against.
 */
const COMPARABLE_FROM = { day: '2025-09-15', week: '2025-09-15', month: '2025-10' } as const

/**
 * A median from a handful of decisions says little (OSF kept only a few a month before August
 * 2025, some years old), so the chart leaves a period's median out below this many decisions.
 */
const MEDIAN_MIN_DECISIONS = { day: 10, week: 50, month: 200 } as const

/** Hour ticks for the time-to-decision axis: whole hours or days, at most five steps. */
function hourTicks(maxHours: number): number[] {
  const steps = [3, 6, 12, 24, 48, 72, 168, 336, 720, 1440, 2160, 4320, 8760]
  const step = steps.find((s) => maxHours / s <= 5) ?? 8760
  const ticks: number[] = []
  for (let t = 0; t <= maxHours + step; t += step) {
    ticks.push(t)
    if (t >= maxHours) break
  }
  return ticks
}

function hourTick(h: number): string {
  return h < 48 ? `${h} h` : `${Math.round(h / 24)} d`
}

function mondayOf(d: Date): Date {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()))
  t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7))
  return t
}

/** The first period of the range, and of the range of the same length before it. */
function bounds(range: (typeof RANGES)[number]): { from: string; before: string | null } {
  const now = new Date()
  if ('days' in range) {
    const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
    from.setUTCDate(from.getUTCDate() - (range.days - 1))
    const before = new Date(from)
    before.setUTCDate(before.getUTCDate() - range.days)
    return { from: from.toISOString().slice(0, 10), before: before.toISOString().slice(0, 10) }
  }
  if ('weeks' in range) {
    const from = mondayOf(now)
    from.setUTCDate(from.getUTCDate() - 7 * (range.weeks - 1))
    const before = new Date(from)
    before.setUTCDate(before.getUTCDate() - 7 * range.weeks)
    return { from: from.toISOString().slice(0, 10), before: before.toISOString().slice(0, 10) }
  }
  if ('months' in range) {
    const m = (offset: number) => {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 1))
      return d.toISOString().slice(0, 7)
    }
    return { from: m(range.months - 1), before: m(2 * range.months - 1) }
  }
  return { from: '0000', before: null }
}

/** Every period from `from` to the current one, so a week or month with nothing still shows. */
function periodsFrom(from: string, unit: TrendUnit): string[] {
  const out: string[] = []
  if (unit === 'week' || unit === 'day') {
    const end = (unit === 'week' ? mondayOf(new Date()) : new Date()).toISOString().slice(0, 10)
    const step = unit === 'week' ? 7 : 1
    const d = new Date(`${from}T00:00:00Z`)
    while (d.toISOString().slice(0, 10) <= end) {
      out.push(d.toISOString().slice(0, 10))
      d.setUTCDate(d.getUTCDate() + step)
    }
  } else {
    const now = new Date()
    const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
      .toISOString()
      .slice(0, 7)
    const d = new Date(`${from}-01T00:00:00Z`)
    while (d.toISOString().slice(0, 7) <= end) {
      out.push(d.toISOString().slice(0, 7))
      d.setUTCMonth(d.getUTCMonth() + 1)
    }
  }
  return out
}

function filled(rows: TrendRow[], from: string, unit: TrendUnit): TrendRow[] {
  const by = new Map(rows.map((r) => [r.period, r]))
  return periodsFrom(from, unit).map(
    (period) =>
      by.get(period) ?? {
        period,
        submitted: 0,
        accepted: 0,
        revisions: 0,
        rejected: 0,
        declined: 0,
        medianHours: null,
        moderators: 0,
      },
  )
}

/** Every decision that period, whatever the outcome. */
function decided(r: TrendRow): number {
  return r.accepted + r.revisions + r.rejected + r.declined
}

interface Totals {
  submitted: number
  decisions: number
  acceptedShare: number | null
  medianHours: number | null
}

function totals(rows: TrendRow[]): Totals {
  const sum = (k: 'submitted' | 'accepted' | 'revisions' | 'rejected' | 'declined') =>
    rows.reduce((s, r) => s + r[k], 0)
  const decisions = sum('accepted') + sum('revisions') + sum('rejected') + sum('declined')
  return {
    submitted: sum('submitted'),
    decisions,
    acceptedShare: decisions ? sum('accepted') / decisions : null,
    medianHours: weightedMedian(
      rows
        .filter((r) => r.medianHours != null)
        .map((r) => ({ value: r.medianHours!, weight: decided(r) })),
    ),
  }
}

export function formatDuration(h: number | null): string {
  if (h == null) return '–'
  return h < 48 ? `${Math.round(h)} h` : `${(h / 24).toFixed(1)} days`
}

function periodLabel(p: string, unit: TrendUnit, long = false): string {
  const d = new Date(unit === 'month' ? `${p}-01T00:00:00Z` : `${p}T00:00:00Z`)
  if (unit !== 'month')
    return d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      ...(long ? { year: 'numeric' } : {}),
      timeZone: 'UTC',
    })
  return d.toLocaleDateString('en-US', {
    month: long ? 'long' : 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

function Delta({
  now,
  before,
  kind,
  goodWhenUp,
  label,
}: {
  now: number | null
  before: number | null
  kind: 'percent' | 'points' | 'duration'
  goodWhenUp: boolean
  label: string
}) {
  if (now == null || before == null || (kind === 'percent' && before === 0)) {
    return null
  }
  const diff = now - before
  if (Math.abs(diff) < 1e-9) return <span className="text-muted">Same as {label}</span>
  const up = diff > 0
  const good = up === goodWhenUp
  const text =
    kind === 'percent'
      ? `${Math.abs(Math.round((diff / before) * 100))}%`
      : kind === 'points'
        ? `${Math.abs(diff * 100).toFixed(1)} pts`
        : formatDuration(Math.abs(diff))
  const Icon = up ? ArrowUpRight : ArrowDownRight
  return (
    <span className="inline-flex items-center gap-1">
      <span
        className={`inline-flex items-center gap-0.5 font-semibold ${good ? 'text-emerald-700' : 'text-accent-700'}`}
      >
        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="sr-only">{up ? 'Up' : 'Down'} </span>
        {text}
      </span>
      <span className="text-muted">vs {label}</span>
    </span>
  )
}

function Figure({ label, value, delta }: { label: string; value: string; delta?: ReactNode }) {
  return (
    <div className="card p-4">
      <div className="text-muted text-xs font-medium">{label}</div>
      <div className="text-ink mt-1 text-3xl font-semibold tracking-tight">{value}</div>
      {delta ? <div className="mt-1 text-xs">{delta}</div> : null}
    </div>
  )
}

function ChartTooltip({
  active,
  payload,
  label,
  unit,
  current,
  format,
}: Partial<TooltipContentProps<number, string>> & {
  unit: TrendUnit
  current: string
  format?: (v: number) => string
}) {
  if (!active || !payload?.length || typeof label !== 'string') return null
  return (
    <div className="border-line bg-surface rounded-md border px-3 py-2 text-xs shadow-md">
      <div className="text-ink mb-1 font-semibold">
        {unit === 'week' ? 'Week of ' : ''}
        {periodLabel(label, unit, true)}
        {label === current ? <span className="text-muted font-normal"> (so far)</span> : null}
      </div>
      <ul className="space-y-0.5">
        {payload.map((p) => (
          <li key={String(p.dataKey)} className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="inline-block h-2 w-2 rounded-full"
              style={{ background: p.color }}
            />
            <span className="text-ink-soft">{p.name}</span>
            <span className="text-ink ml-auto pl-4 font-medium tabular-nums">
              {p.value == null
                ? '–'
                : format
                  ? format(Number(p.value))
                  : Number(p.value).toLocaleString('en')}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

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

function ChartCard({
  title,
  legend,
  className = '',
  children,
}: {
  title: string
  legend?: ReactNode
  className?: string
  children: React.ReactElement
}) {
  return (
    <section className={`card p-5 ${className}`}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="text-base font-semibold">{title}</h3>
        {legend}
      </div>
      <div className="h-64" aria-hidden="true">
        <ResponsiveContainer width="100%" height="100%">
          {children}
        </ResponsiveContainer>
      </div>
    </section>
  )
}

export function Trends() {
  const [range, setRange] = useState<RangeKey>('12m')
  const r = RANGES.find((x) => x.key === range)!
  const unit: TrendUnit = r.unit
  const { data, isLoading, error } = useQuery({
    queryKey: ['staff-trends', unit],
    queryFn: () =>
      apiGet<{ unit: TrendUnit; rows: TrendRow[] }>(`/api/moderation/trends?unit=${unit}`),
    staleTime: 5 * 60_000,
  })

  const view = useMemo(() => {
    if (!data) return null
    const { from, before } = bounds(r)
    const start = r.key === 'all' ? (data.rows[0]?.period ?? from) : from
    const rows = filled(data.rows, start, unit)
    const comparable = before != null && before >= COMPARABLE_FROM[unit]
    const prior = comparable ? data.rows.filter((x) => x.period >= before && x.period < from) : null
    const chart = rows.map((x) => ({
      ...x,
      medianHours:
        x.medianHours == null || decided(x) < MEDIAN_MIN_DECISIONS[unit]
          ? null
          : Math.round(x.medianHours * 10) / 10,
    }))
    const maxHours = Math.max(1, ...chart.map((x) => x.medianHours ?? 0))
    return {
      rows,
      chart,
      ticks: hourTicks(maxHours),
      now: totals(rows),
      prior: prior?.length ? totals(prior) : null,
      current: rows.at(-1)?.period ?? '',
    }
  }, [data, r, unit])

  const priorLabel = `previous ${r.label}`
  const tick = (p: string) => periodLabel(p, unit)

  return (
    <section aria-labelledby="trends-h" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="trends-h" className="text-lg">
          Moderation
        </h2>
        <div
          role="group"
          aria-label="Range"
          className="border-line bg-surface flex rounded-md border p-0.5"
        >
          {RANGES.map((x) => (
            <button
              key={x.key}
              type="button"
              aria-pressed={x.key === range}
              onClick={() => setRange(x.key)}
              className={`rounded px-3 py-1 text-sm font-medium transition-colors ${
                x.key === range ? 'bg-brand-600 text-white' : 'text-ink-soft hover:text-ink'
              }`}
            >
              {x.label}
            </button>
          ))}
        </div>
      </div>

      {isLoading ? (
        <Loading label="Loading moderation figures" variant="block" />
      ) : error || !view ? (
        <ErrorNote error={error ?? 'No data'} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Figure
              label="Submitted"
              value={view.now.submitted.toLocaleString('en')}
              delta={
                r.key === 'all' ? null : (
                  <Delta
                    now={view.now.submitted}
                    before={view.prior?.submitted ?? null}
                    kind="percent"
                    goodWhenUp
                    label={priorLabel}
                  />
                )
              }
            />
            <Figure
              label="Decisions"
              value={view.now.decisions.toLocaleString('en')}
              delta={
                r.key === 'all' ? null : (
                  <Delta
                    now={view.now.decisions}
                    before={view.prior?.decisions ?? null}
                    kind="percent"
                    goodWhenUp
                    label={priorLabel}
                  />
                )
              }
            />
            <Figure
              label="Accepted"
              value={
                view.now.acceptedShare == null
                  ? '–'
                  : `${Math.round(view.now.acceptedShare * 100)}%`
              }
              delta={
                view.prior?.acceptedShare != null ? (
                  <span className="text-muted">
                    {Math.round(view.prior.acceptedShare * 100)}% the {priorLabel}
                  </span>
                ) : null
              }
            />
            <Figure
              label="Median time to decision"
              value={formatDuration(view.now.medianHours)}
              delta={
                r.key === 'all' ? null : (
                  <Delta
                    now={view.now.medianHours}
                    before={view.prior?.medianHours ?? null}
                    kind="duration"
                    goodWhenUp={false}
                    label={priorLabel}
                  />
                )
              }
            />
          </div>

          <ChartCard
            title="Submissions and decisions"
            legend={
              <Legend
                items={[
                  { label: 'Accepted', color: COLOR.accepted },
                  { label: 'Revisions requested', color: COLOR.revisions },
                  { label: 'Rejected', color: COLOR.rejected },
                  { label: 'Declined', color: COLOR.declined },
                  { label: 'Submitted', color: COLOR.submitted, line: true },
                ]}
              />
            }
          >
            <ComposedChart data={view.chart} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="var(--line)" vertical={false} />
              <XAxis
                dataKey="period"
                tickFormatter={tick}
                tick={AXIS_TICK}
                tickLine={false}
                axisLine={{ stroke: 'var(--line)' }}
                minTickGap={28}
              />
              <YAxis
                tick={AXIS_TICK}
                tickLine={false}
                axisLine={false}
                width={44}
                allowDecimals={false}
                tickFormatter={(v: number) =>
                  v >= 10_000 ? `${v / 1000}K` : v.toLocaleString('en')
                }
              />
              <Tooltip
                cursor={{ fill: 'var(--color-brand-50)' }}
                content={<ChartTooltip unit={unit} current={view.current} />}
              />
              <Bar
                animationDuration={300}
                dataKey="accepted"
                name="Accepted"
                stackId="d"
                fill={COLOR.accepted}
                maxBarSize={24}
                stroke="var(--surface)"
                strokeWidth={1}
              />
              <Bar
                animationDuration={300}
                dataKey="revisions"
                name="Revisions requested"
                stackId="d"
                fill={COLOR.revisions}
                maxBarSize={24}
                stroke="var(--surface)"
                strokeWidth={1}
              />
              <Bar
                animationDuration={300}
                dataKey="rejected"
                name="Rejected"
                stackId="d"
                fill={COLOR.rejected}
                maxBarSize={24}
                stroke="var(--surface)"
                strokeWidth={1}
              />
              <Bar
                animationDuration={300}
                dataKey="declined"
                name="Declined"
                stackId="d"
                fill={COLOR.declined}
                maxBarSize={24}
                stroke="var(--surface)"
                strokeWidth={1}
              />
              <Line
                animationDuration={300}
                dataKey="submitted"
                name="Submitted"
                type="monotone"
                stroke={COLOR.submitted}
                strokeWidth={2}
                dot={false}
                activeDot={{ r: 4, stroke: 'var(--surface)', strokeWidth: 2 }}
              />
            </ComposedChart>
          </ChartCard>

          <div className="grid gap-4 lg:grid-cols-2">
            <ChartCard title="Median time to decision">
              <LineChart data={view.chart} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid stroke="var(--line)" vertical={false} />
                <XAxis
                  dataKey="period"
                  tickFormatter={tick}
                  tick={AXIS_TICK}
                  tickLine={false}
                  axisLine={{ stroke: 'var(--line)' }}
                  minTickGap={28}
                />
                <YAxis
                  tick={AXIS_TICK}
                  tickLine={false}
                  axisLine={false}
                  width={44}
                  ticks={view.ticks}
                  domain={[0, view.ticks.at(-1) ?? 'auto']}
                  tickFormatter={hourTick}
                />
                <Tooltip
                  cursor={{ stroke: 'var(--line)' }}
                  content={
                    <ChartTooltip
                      unit={unit}
                      current={view.current}
                      format={(v) => formatDuration(v)}
                    />
                  }
                />
                <Line
                  animationDuration={300}
                  dataKey="medianHours"
                  name="Median"
                  type="monotone"
                  stroke={COLOR.accepted}
                  strokeWidth={2}
                  dot={false}
                  activeDot={{ r: 4, stroke: 'var(--surface)', strokeWidth: 2 }}
                  connectNulls={false}
                />
              </LineChart>
            </ChartCard>

            <ChartCard title="Moderators making decisions">
              <BarChart data={view.chart} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid stroke="var(--line)" vertical={false} />
                <XAxis
                  dataKey="period"
                  tickFormatter={tick}
                  tick={AXIS_TICK}
                  tickLine={false}
                  axisLine={{ stroke: 'var(--line)' }}
                  minTickGap={28}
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
                  content={<ChartTooltip unit={unit} current={view.current} />}
                />
                <Bar
                  animationDuration={300}
                  dataKey="moderators"
                  name="Moderators"
                  fill={COLOR.accepted}
                  maxBarSize={24}
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ChartCard>
          </div>

          <details className="text-sm">
            <summary className="btn-link cursor-pointer">Show as a table</summary>
            <div className="card mt-2 max-h-96 overflow-auto">
              <table className="w-full text-left text-sm tabular-nums">
                <caption className="sr-only">Moderation per {unit}</caption>
                <thead className="bg-paper text-muted sticky top-0 text-xs">
                  <tr className="border-line border-b">
                    <th scope="col" className="px-3 py-2 font-medium">
                      {unit === 'week' ? 'Week of' : unit === 'day' ? 'Day' : 'Month'}
                    </th>
                    {[
                      'Submitted',
                      'Accepted',
                      'Revisions requested',
                      'Rejected',
                      'Declined',
                      'Median time to decision',
                      'Moderators',
                    ].map((h) => (
                      <th key={h} scope="col" className="px-3 py-2 text-right font-medium">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-line divide-y">
                  {[...view.rows].reverse().map((x) => (
                    <tr key={x.period}>
                      <th scope="row" className="px-3 py-1.5 font-normal">
                        {periodLabel(x.period, unit, true)}
                      </th>
                      <td className="px-3 py-1.5 text-right">{x.submitted.toLocaleString('en')}</td>
                      <td className="px-3 py-1.5 text-right">{x.accepted.toLocaleString('en')}</td>
                      <td className="px-3 py-1.5 text-right">{x.revisions.toLocaleString('en')}</td>
                      <td className="px-3 py-1.5 text-right">{x.rejected.toLocaleString('en')}</td>
                      <td className="px-3 py-1.5 text-right">{x.declined.toLocaleString('en')}</td>
                      <td className="px-3 py-1.5 text-right">{formatDuration(x.medianHours)}</td>
                      <td className="px-3 py-1.5 text-right">{x.moderators}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </section>
  )
}

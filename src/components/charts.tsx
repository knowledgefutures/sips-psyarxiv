/**
 * Pieces every chart shares: axis ticks, the grid, a legend and a tooltip, drawn from the
 * theme's tokens. Used by /stats and the staff trends, both loaded on demand, so recharts stays
 * out of the first page's code.
 */
import type { ReactNode } from 'react'
import { CartesianGrid, type TooltipContentProps } from 'recharts'

export const AXIS_TICK = { fontSize: 12, fill: 'var(--muted)' }

/** Horizontal rules only. An element, not a component: recharts reads its children's types. */
export const GRID = <CartesianGrid stroke="var(--line)" vertical={false} />

export function ChartLegend({
  items,
}: {
  items: { label: string; color: string; line?: boolean }[]
}) {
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

/**
 * The tooltip for recharts' `content`: a heading from the hovered label, then each series'
 * value. `reverse` lists stacked series top first, as they are drawn.
 */
export function ChartTooltip({
  active,
  payload,
  label,
  title,
  format = (v) => v.toLocaleString('en'),
  reverse = false,
}: Partial<TooltipContentProps<number, string>> & {
  title: (label: string) => ReactNode
  format?: (v: number) => string
  reverse?: boolean
}) {
  if (!active || !payload?.length || label == null) return null
  const rows = reverse ? [...payload].reverse() : payload
  return (
    <div className="border-line bg-surface rounded-md border px-3 py-2 text-xs shadow-md">
      <div className="text-ink mb-1 font-semibold">{title(String(label))}</div>
      <ul className="space-y-0.5">
        {rows.map((p) => (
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

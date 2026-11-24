/**
 * The overview's "Custom" range: a button at the end of the range control that opens a small
 * popover with a start and an end date, a few shortcuts, and Apply. Once applied the button
 * shows the range it stands for. Escape or a click outside closes it without changing anything.
 */
import { CalendarRange } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'

export interface DateRange {
  /** YYYY-MM-DD, inclusive. */
  from: string
  to: string
}

/** Moderation figures start in 2018 (OSF's history). */
const EARLIEST = '2018-01-01'

const iso = (d: Date) => d.toISOString().slice(0, 10)

function today(): string {
  return iso(new Date())
}

function shortcuts(): { label: string; range: DateRange }[] {
  const now = new Date()
  const y = now.getUTCFullYear()
  const m = now.getUTCMonth()
  const startOfMonth = (yy: number, mm: number) => iso(new Date(Date.UTC(yy, mm, 1)))
  const endOfMonth = (yy: number, mm: number) => iso(new Date(Date.UTC(yy, mm + 1, 0)))
  const quarter = Math.floor(m / 3)
  return [
    { label: 'This month', range: { from: startOfMonth(y, m), to: today() } },
    { label: 'Last month', range: { from: startOfMonth(y, m - 1), to: endOfMonth(y, m - 1) } },
    { label: 'This quarter', range: { from: startOfMonth(y, quarter * 3), to: today() } },
    { label: 'This year', range: { from: `${y}-01-01`, to: today() } },
    { label: 'Last year', range: { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` } },
  ]
}

/** "Mar 1 – Jun 30, 2026", or with both years when they differ. */
export function formatRange(r: DateRange): string {
  const d = (s: string) => new Date(`${s}T00:00:00Z`)
  const a = d(r.from)
  const b = d(r.to)
  const sameYear = a.getUTCFullYear() === b.getUTCFullYear()
  const fmt = (x: Date, year: boolean) =>
    x.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      ...(year ? { year: 'numeric' } : {}),
      timeZone: 'UTC',
    })
  return `${fmt(a, !sameYear)} – ${fmt(b, true)}`
}

export function CustomRange({
  value,
  active,
  onApply,
}: {
  value: DateRange | null
  active: boolean
  onApply: (range: DateRange) => void
}) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<DateRange>(
    () => value ?? { from: shortcuts()[3]!.range.from, to: today() },
  )
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const first = useRef<HTMLInputElement>(null)
  const id = useId()

  const close = (refocus = true) => {
    setOpen(false)
    if (refocus) button.current?.focus()
  }

  useEffect(() => {
    if (!open) return
    first.current?.focus()
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node
      if (!panel.current?.contains(t) && !button.current?.contains(t)) close(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const max = today()
  const valid =
    !!draft.from &&
    !!draft.to &&
    draft.from <= draft.to &&
    draft.from >= EARLIEST &&
    draft.to <= max

  return (
    <div className="relative">
      <button
        ref={button}
        type="button"
        aria-pressed={active}
        aria-expanded={open}
        aria-controls={open ? `${id}-panel` : undefined}
        onClick={() => {
          if (!open) setDraft(value ?? draft)
          setOpen((o) => !o)
        }}
        className={`inline-flex items-center gap-1.5 rounded px-3 py-1 text-sm font-medium whitespace-nowrap transition-colors ${
          active ? 'bg-brand-600 text-white' : 'text-ink-soft hover:text-ink'
        }`}
      >
        <CalendarRange className="h-3.5 w-3.5" aria-hidden="true" />
        {active && value ? formatRange(value) : 'Custom'}
      </button>

      {open ? (
        <div
          ref={panel}
          id={`${id}-panel`}
          role="dialog"
          aria-label="Custom range"
          className="border-line bg-surface absolute top-full right-0 z-30 mt-2 w-[22rem] rounded-lg border p-4 shadow-xl"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (!valid) return
              onApply(draft)
              close()
            }}
          >
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor={`${id}-from`} className="label">
                  From
                </label>
                <input
                  ref={first}
                  id={`${id}-from`}
                  type="date"
                  className="input"
                  min={EARLIEST}
                  max={draft.to || max}
                  value={draft.from}
                  onChange={(e) => setDraft((d) => ({ ...d, from: e.target.value }))}
                />
              </div>
              <div>
                <label htmlFor={`${id}-to`} className="label">
                  To
                </label>
                <input
                  id={`${id}-to`}
                  type="date"
                  className="input"
                  min={draft.from || EARLIEST}
                  max={max}
                  value={draft.to}
                  onChange={(e) => setDraft((d) => ({ ...d, to: e.target.value }))}
                />
              </div>
            </div>

            <div className="mt-3 flex flex-wrap gap-1.5">
              {shortcuts().map((s) => {
                const on = s.range.from === draft.from && s.range.to === draft.to
                return (
                  <button
                    key={s.label}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setDraft(s.range)}
                    className={`rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors ${
                      on
                        ? 'border-brand-600 bg-brand-50 text-brand-800'
                        : 'border-line text-ink-soft hover:border-brand-300 hover:text-ink'
                    }`}
                  >
                    {s.label}
                  </button>
                )
              })}
            </div>

            <div className="border-line mt-4 flex items-center justify-between gap-3 border-t pt-3">
              <span className="text-muted text-xs tabular-nums">
                {valid ? formatRange(draft) : 'Choose a start and an end'}
              </span>
              <span className="flex gap-2">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => close()}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary btn-sm" disabled={!valid}>
                  Apply
                </button>
              </span>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  )
}

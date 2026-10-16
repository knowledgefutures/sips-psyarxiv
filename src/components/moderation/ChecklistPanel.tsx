/**
 * What the moderator verified (crum M5). Recorded with the decision, so on resubmission the
 * next moderator sees which items failed last time and can check those first.
 */
import { CHECKLIST, type ChecklistValue } from '~/shared/workflow'

const OPTIONS: { v: ChecklistValue; label: string; short: string }[] = [
  { v: 'pass', label: 'OK', short: '✓' },
  { v: 'fail', label: 'Problem', short: '✗' },
  { v: 'na', label: 'Not applicable', short: '–' },
]

export function ChecklistPanel({
  value,
  onChange,
  previous,
}: {
  value: Record<string, ChecklistValue>
  onChange: (v: Record<string, ChecklistValue>) => void
  previous: Record<string, ChecklistValue> | null
}) {
  const failedBefore = previous ? CHECKLIST.filter((c) => previous[c.key] === 'fail') : []
  return (
    <section aria-labelledby="check-h" className="card p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h2
          id="check-h"
          className="text-muted font-sans text-sm font-semibold tracking-wide uppercase"
        >
          Checks
        </h2>
        <button
          type="button"
          className="text-brand-600 text-xs hover:underline"
          onClick={() =>
            onChange(Object.fromEntries(CHECKLIST.map((c) => [c.key, 'pass' as ChecklistValue])))
          }
        >
          Mark all OK
        </button>
      </div>
      {failedBefore.length ? (
        <p className="border-accent-400 bg-accent-50 text-accent-700 mt-2 rounded-md border px-3 py-2 text-xs">
          Last time this failed: {failedBefore.map((c) => c.label.toLowerCase()).join('; ')}. Check
          those first.
        </p>
      ) : null}
      <ul className="mt-2 space-y-1.5">
        {CHECKLIST.map((c) => {
          const was = previous?.[c.key]
          return (
            <li key={c.key} className="flex items-center justify-between gap-3">
              <span
                className={`text-sm ${was === 'fail' ? 'text-accent-700 font-medium' : 'text-ink'}`}
              >
                {c.label}
              </span>
              <span
                role="radiogroup"
                aria-label={c.label}
                className="border-line flex shrink-0 overflow-hidden rounded-md border"
              >
                {OPTIONS.map((o) => {
                  const on = value[c.key] === o.v
                  return (
                    <button
                      key={o.v}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      aria-label={o.label}
                      title={o.label}
                      onClick={() => {
                        const next = { ...value }
                        if (on) delete next[c.key]
                        else next[c.key] = o.v
                        onChange(next)
                      }}
                      className={`w-8 py-0.5 text-sm ${
                        on
                          ? o.v === 'fail'
                            ? 'bg-accent-600 text-white'
                            : o.v === 'pass'
                              ? 'bg-emerald-700 text-white'
                              : 'bg-ink-soft text-white'
                          : 'bg-surface text-muted hover:bg-brand-50'
                      }`}
                    >
                      {o.short}
                    </button>
                  )
                })}
              </span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

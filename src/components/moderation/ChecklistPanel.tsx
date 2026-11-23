/**
 * What the moderator verified (crum M5). Recorded with the decision, so on resubmission the
 * next moderator sees which items failed last time and can check those first. The checks and
 * their messages to the authors are kept by admins (Staff, Moderation checks).
 */
import { Check, Minus, X, type LucideIcon } from 'lucide-react'

import { Notice } from '~/components/ui'
import type { ChecklistValue, ModerationCheck } from '~/shared/checks'

import { Panel } from './frame'

const OPTIONS: { v: ChecklistValue; label: string; Icon: LucideIcon }[] = [
  { v: 'pass', label: 'OK', Icon: Check },
  { v: 'fail', label: 'Problem', Icon: X },
  { v: 'na', label: 'Not applicable', Icon: Minus },
]

export function ChecklistPanel({
  checks,
  value,
  onChange,
  previous,
}: {
  /** The active checks. */
  checks: ModerationCheck[]
  value: Record<string, ChecklistValue>
  onChange: (v: Record<string, ChecklistValue>) => void
  previous: Record<string, ChecklistValue> | null
}) {
  const failedBefore = previous ? checks.filter((c) => previous[c.key] === 'fail') : []
  return (
    <Panel
      id="check-h"
      title="Checks"
      action={
        <button
          type="button"
          className="btn-link text-xs"
          onClick={() =>
            onChange(Object.fromEntries(checks.map((c) => [c.key, 'pass' as ChecklistValue])))
          }
        >
          Mark all OK
        </button>
      }
    >
      {failedBefore.length ? (
        <Notice tone="error" className="mb-2">
          Failed at the previous review: {failedBefore.map((c) => c.label.toLowerCase()).join('; ')}
          . Check these first.
        </Notice>
      ) : null}
      <ul className="mt-2 space-y-1.5">
        {checks.map((c) => {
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
                      className={`inline-flex w-8 items-center justify-center py-1 text-sm ${
                        on
                          ? o.v === 'fail'
                            ? 'bg-accent-600 text-white'
                            : o.v === 'pass'
                              ? 'bg-emerald-700 text-white'
                              : 'bg-ink-soft text-white'
                          : 'bg-surface text-muted hover:bg-brand-50'
                      }`}
                    >
                      <o.Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )
                })}
              </span>
            </li>
          )
        })}
      </ul>
      {checks.some((c) => value[c.key] === 'fail' && c.message) ? (
        <p className="text-muted mt-2 text-xs">
          Checks marked as a problem add their note to the message to the authors.
        </p>
      ) : null}
    </Panel>
  )
}

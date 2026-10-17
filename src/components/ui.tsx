/**
 * Small shared pieces every area uses: page headers, state badges, empty and loading states,
 * date formatting. Area-specific components live in components/{public,submit,moderation,admin}/.
 */
import type { ReactNode } from 'react'

import { STATES, type SubmissionState } from '~/shared/workflow'

export function PageHeader({
  title,
  subtitle,
  actions,
  eyebrow,
}: {
  title: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
  eyebrow?: ReactNode
}) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        {eyebrow ? (
          <div className="text-accent-600 mb-1 text-xs font-semibold tracking-wide uppercase">
            {eyebrow}
          </div>
        ) : null}
        <h1 className="text-3xl">{title}</h1>
        {subtitle ? <p className="text-ink-soft mt-1 max-w-2xl">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap gap-2">{actions}</div> : null}
    </div>
  )
}

const STATE_TONE: Record<SubmissionState, string> = {
  draft: 'border-line bg-paper text-ink-soft',
  pending: 'border-amber-300 bg-amber-50 text-amber-900',
  revisions_requested: 'border-sky-300 bg-sky-50 text-sky-900',
  accepted: 'border-emerald-300 bg-emerald-50 text-emerald-900',
  rejected: 'border-accent-400 bg-accent-50 text-accent-700',
  declined: 'border-accent-600 bg-accent-100 text-accent-700',
  canceled: 'border-line bg-paper text-muted',
}

export function StateBadge({ state }: { state: SubmissionState }) {
  return <span className={`badge ${STATE_TONE[state]}`}>{STATES[state].label}</span>
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="card px-6 py-12 text-center">
      <div className="text-ink font-medium">{title}</div>
      {children ? <div className="text-muted mt-1 text-sm">{children}</div> : null}
    </div>
  )
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div role="status" className="text-muted py-12 text-center text-sm">
      {label}
    </div>
  )
}

export function ErrorNote({ error }: { error: unknown }) {
  const msg = error instanceof Error ? error.message : String(error)
  return (
    <div
      role="alert"
      className="card border-accent-400 bg-accent-50 text-accent-700 px-4 py-3 text-sm"
    >
      {msg}
    </div>
  )
}

/** `2024-08-23 17:00:34` (UTC) → "23 Aug 2024". */
export function formatDate(d: string | null | undefined, withTime = false): string {
  if (!d) return '—'
  const date = new Date(d.includes('T') ? d : d.replace(' ', 'T') + 'Z')
  if (Number.isNaN(date.getTime())) return d
  return date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  })
}

/** "3 days ago", "2 years ago" — for account age and queue age. */
export function timeAgo(d: string | null | undefined): string {
  if (!d) return '—'
  const date = new Date(d.includes('T') ? d : d.replace(' ', 'T') + 'Z')
  const s = (Date.now() - date.getTime()) / 1000
  const units: [number, string][] = [
    [31536000, 'year'],
    [2592000, 'month'],
    [86400, 'day'],
    [3600, 'hour'],
    [60, 'minute'],
  ]
  for (const [secs, name] of units) {
    const n = Math.floor(s / secs)
    if (n >= 1) return `${n} ${name}${n === 1 ? '' : 's'} ago`
  }
  return 'just now'
}

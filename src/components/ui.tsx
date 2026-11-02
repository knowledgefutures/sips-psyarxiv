/**
 * Small shared pieces every area uses: page headers, state badges, empty and loading states,
 * date formatting. Area-specific components live in components/{public,submit,moderation,admin}/.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { NavLink } from 'react-router'

import { ApiError } from '~/lib/api-client'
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

/**
 * Loading placeholder: shimmering lines that hold roughly the space the content will take, so
 * the page doesn't jump when it arrives. Invisible for the first 200 ms, so a fast load shows
 * nothing at all instead of a flash.
 */
export function Loading({
  label = 'Loading',
  rows = 4,
  variant = 'list',
}: {
  label?: string
  rows?: number
  /** `list` — stacked items; `block` — one tall panel; `inline` — a single short line. */
  variant?: 'list' | 'block' | 'inline'
}) {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setShown(true), 200)
    return () => clearTimeout(t)
  }, [])
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={label}
      className={`transition-opacity duration-300 ${shown ? 'opacity-100' : 'opacity-0'}`}
    >
      <span className="sr-only">{label}…</span>
      {variant === 'inline' ? (
        <div aria-hidden="true" className="bg-brand-50 h-4 w-40 animate-pulse rounded" />
      ) : variant === 'block' ? (
        <div aria-hidden="true" className="bg-brand-50 h-64 w-full animate-pulse rounded-lg" />
      ) : (
        <div aria-hidden="true" className="space-y-5">
          {Array.from({ length: rows }, (_, i) => (
            <div key={i} className="border-line animate-pulse space-y-2 border-b pb-5">
              <div className="bg-brand-50 h-3 w-32 rounded" />
              <div className="bg-brand-100 h-4 w-4/5 rounded" />
              <div className="bg-brand-50 h-3 w-1/2 rounded" />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function ErrorNote({ error }: { error: unknown }) {
  const msg = error instanceof Error ? error.message : String(error)
  // An unexpected server error says so plainly; the reference and cause are folded away for
  // anyone writing to support.
  const tech =
    error instanceof ApiError && (error.ref || error.detail)
      ? [error.ref ? `Reference ${error.ref}` : '', error.detail ?? ''].filter(Boolean).join(' · ')
      : null
  return (
    <div
      role="alert"
      className="card border-accent-400 bg-accent-50 text-accent-700 px-4 py-3 text-sm"
    >
      {msg}
      {tech ? (
        <details className="mt-1">
          <summary className="cursor-pointer text-xs">Technical details</summary>
          <p className="mt-1 font-mono text-xs break-words">{tech}</p>
        </details>
      ) : null}
    </div>
  )
}

/** `2024-08-23 17:00:34` (UTC) → "Aug 23, 2024". */
export function formatDate(d: string | null | undefined, withTime = false): string {
  if (!d) return '–'
  const date = new Date(d.includes('T') ? d : d.replace(' ', 'T') + 'Z')
  if (Number.isNaN(date.getTime())) return d
  return date.toLocaleDateString('en-US', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  })
}

/** "3 days ago", "2 years ago" — for account age and queue age. */
export function timeAgo(d: string | null | undefined): string {
  if (!d) return '–'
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

/**
 * The standard page container. Every page's header starts at the same left edge; `narrow`
 * (forms) and `reading` (prose) constrain the content's width without re-centring it, so the
 * title doesn't jump sideways from page to page.
 */
export function Page({
  children,
  width = 'full',
  className = '',
}: {
  children: ReactNode
  width?: 'full' | 'narrow' | 'reading'
  className?: string
}) {
  const inner = width === 'narrow' ? 'max-w-2xl' : width === 'reading' ? 'max-w-3xl' : ''
  return (
    <div className={`page py-8 sm:py-10 ${className}`}>
      {inner ? <div className={inner}>{children}</div> : children}
    </div>
  )
}

const NOTICE_TONE = {
  info: 'border-brand-200 bg-brand-50 text-ink',
  success: 'border-emerald-300 bg-emerald-50 text-emerald-950',
  warning: 'border-amber-300 bg-amber-50 text-amber-950',
  error: 'border-accent-400 bg-accent-50 text-accent-700',
} as const

/**
 * A callout: a confirmation, a caution, a note about the prototype. One look everywhere;
 * `action` sits at the right on wide screens.
 */
export function Notice({
  tone = 'info',
  title,
  children,
  action,
  className = '',
}: {
  tone?: keyof typeof NOTICE_TONE
  title?: ReactNode
  children?: ReactNode
  action?: ReactNode
  className?: string
}) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`flex flex-col gap-2 rounded-md border px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between ${NOTICE_TONE[tone]} ${className}`}
    >
      <div className="min-w-0">
        {title ? <div className="font-semibold">{title}</div> : null}
        {children ? <div className={title ? 'mt-0.5' : ''}>{children}</div> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  )
}

/** Sub-navigation tabs for an area (moderation, admin). */
export function TabNav({
  label,
  items,
}: {
  label: string
  items: { to: string; label: ReactNode; count?: number | null | undefined; end?: boolean }[]
}) {
  return (
    <nav aria-label={label} className="border-line mb-6 flex gap-6 overflow-x-auto border-b">
      {items.map((it) => (
        <NavLink
          key={it.to}
          to={it.to}
          end={it.end ?? false}
          className={({ isActive }) =>
            `inline-flex shrink-0 items-center gap-2 border-b-2 px-1 pb-2 text-sm font-medium whitespace-nowrap ${
              isActive
                ? 'border-brand-600 text-ink'
                : 'text-ink-soft hover:border-line hover:text-ink border-transparent'
            }`
          }
        >
          {it.label}
          {it.count != null ? (
            <span className="bg-brand-50 text-brand-700 rounded-full px-2 py-0.5 text-xs tabular-nums">
              {it.count}
            </span>
          ) : null}
        </NavLink>
      ))}
    </nav>
  )
}

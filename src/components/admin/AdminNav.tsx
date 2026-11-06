/**
 * Admin area frame and shared pieces: role gate, title, sub-navigation, stat tiles and the one
 * table style every admin list uses.
 */
import type { ReactNode } from 'react'

import { RoleGate } from '~/components/moderation/Gate'
import { Page, PageHeader, TabNav } from '~/components/ui'

const LINKS = [
  { to: '/admin', label: 'Overview', end: true },
  { to: '/admin/people', label: 'People' },
  { to: '/admin/messages', label: 'Message templates' },
  { to: '/admin/checks', label: 'Moderation checks' },
  { to: '/admin/subjects', label: 'Subjects' },
  { to: '/admin/members', label: 'Members' },
  { to: '/admin/email', label: 'Email log' },
  { to: '/admin/feedback', label: 'Feedback' },
  { to: '/admin/data', label: 'Data' },
  { to: '/admin/osf', label: 'OSF import' },
]

export function AdminFrame({
  title,
  subtitle,
  actions,
  children,
}: {
  title: string
  subtitle?: ReactNode
  actions?: ReactNode
  children: ReactNode
}) {
  return (
    <RoleGate need="admin">
      <Page>
        <PageHeader eyebrow="Admin" title={title} subtitle={subtitle} actions={actions} />
        <TabNav label="Admin" items={LINKS} />
        {children}
      </Page>
    </RoleGate>
  )
}

/** A figure tile: label, big number, optional hint. Used on the overview and the OSF page. */
export function Stat({
  label,
  value,
  hint,
}: {
  label: string
  value: ReactNode
  hint?: ReactNode
}) {
  return (
    <div className="card p-4">
      <div className="text-muted text-xs font-medium">{label}</div>
      <div className="text-ink mt-1 font-serif text-3xl tabular-nums">{value}</div>
      {hint ? <div className="text-muted mt-1 text-xs">{hint}</div> : null}
    </div>
  )
}

/** A grid of Stat tiles. */
export function StatGrid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{children}</div>
}

/** A titled section of an admin page: heading, optional hint and action, then content. */
export function Section({
  title,
  hint,
  action,
  children,
  className = '',
}: {
  title: string
  hint?: ReactNode
  action?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={className}>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-xl">{title}</h2>
          {hint ? <p className="text-muted mt-0.5 text-sm">{hint}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

/** A card with a heading: the panels on the overview and the OSF import page. */
export function Card({
  title,
  action,
  children,
  className = '',
}: {
  title: ReactNode
  action?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={`card p-5 ${className}`}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

/** Label–value rows, ruled: "Accepted 12", "Jane Doe 30 decisions". */
export function KeyValueList({
  items,
  empty = 'Nothing yet.',
}: {
  items: { key: string; label: ReactNode; value: ReactNode }[]
  empty?: string
}) {
  if (!items.length) return <p className="text-muted text-sm">{empty}</p>
  return (
    <ul className="space-y-2 text-sm">
      {items.map((it) => (
        <li key={it.key} className="border-line flex justify-between gap-3 border-b pb-1.5">
          <span className="text-ink-soft">{it.label}</span>
          <span className="font-medium tabular-nums">{it.value}</span>
        </li>
      ))}
    </ul>
  )
}

/**
 * The admin table: a card with a horizontally scrollable table, a ruled header row and even
 * cell padding. Use `<th className={TH}>` and `<td className={TD}>` inside.
 */
export function Table({ caption, children }: { caption?: string; children: ReactNode }) {
  return (
    // `relative` so sr-only header text (absolutely positioned) is clipped by the scroller
    // instead of widening the page on a phone.
    <div className="card relative overflow-x-auto">
      <table className="w-full text-sm">
        {caption ? <caption className="sr-only">{caption}</caption> : null}
        {children}
      </table>
    </div>
  )
}
export const THEAD_ROW = 'border-line text-muted border-b bg-paper/60 text-left text-xs'
export const TH = 'px-3 py-2 font-medium'
export const TD = 'px-3 py-2 align-top'
export const TBODY = 'divide-line divide-y'

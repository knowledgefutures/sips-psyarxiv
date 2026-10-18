/** Admin area frame: role gate, title and sub-navigation. */
import type { ReactNode } from 'react'
import { NavLink } from 'react-router'

import { RoleGate } from '~/components/moderation/Gate'
import { PageHeader } from '~/components/ui'

const LINKS = [
  { to: '/admin', label: 'Overview', end: true },
  { to: '/admin/people', label: 'People' },
  { to: '/admin/messages', label: 'Message set' },
  { to: '/admin/subjects', label: 'Subjects' },
  { to: '/admin/email', label: 'Email log' },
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
      <div className="page py-8">
        <PageHeader eyebrow="Admin" title={title} subtitle={subtitle} actions={actions} />
        <nav
          aria-label="Admin"
          className="border-line mb-6 flex flex-wrap gap-x-6 gap-y-2 border-b"
        >
          {LINKS.map((l) => (
            <NavLink
              key={l.to}
              to={l.to}
              end={l.end ?? false}
              className={({ isActive }) =>
                `border-b-2 px-1 pb-2 text-sm font-medium ${
                  isActive
                    ? 'border-brand-600 text-ink'
                    : 'text-ink-soft hover:border-line hover:text-ink border-transparent'
                }`
              }
            >
              {l.label}
            </NavLink>
          ))}
        </nav>
        {children}
      </div>
    </RoleGate>
  )
}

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

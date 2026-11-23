/**
 * The staff area: moderation and administration in one place under /staff. A navigation column
 * pinned to the left edge under the site header, in four groups (what is waiting, the catalog,
 * the settings admins keep, and the running of the site), and the page beside it at the full
 * width of the window. Moderators see the first two groups; admins all four. Below the `lg`
 * width the navigation is a scrolling row above the page.
 */
import { useQuery } from '@tanstack/react-query'
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router'

import { apiGet } from '~/lib/api-client'
import { useAppContext } from '~/lib/context'

import { StaffAreaContext } from './context'

export interface StaffSummary {
  pending: number
  withdrawals: number
  /** New feedback notes; null for moderators, who don't see feedback. */
  feedback: number | null
}

/** What is waiting, for the sidebar's counts. Refreshed every minute while staff are here. */
export function useStaffSummary(enabled = true) {
  return useQuery({
    queryKey: ['mod-summary'],
    queryFn: () => apiGet<StaffSummary>('/api/moderation/summary'),
    refetchInterval: 60_000,
    enabled,
  })
}

interface StaffLink {
  to: string
  label: string
  /** Matches only its own path, not what is under it (the overview). */
  end?: boolean
  count?: keyof StaffSummary
}

const GROUPS: { heading: string; admin: boolean; links: StaffLink[] }[] = [
  {
    heading: 'Queue',
    admin: false,
    links: [
      { to: '/staff', label: 'Overview', end: true },
      { to: '/staff/submissions', label: 'Submissions', count: 'pending' },
      { to: '/staff/withdrawals', label: 'Withdrawal requests', count: 'withdrawals' },
    ],
  },
  {
    heading: 'Catalog',
    admin: false,
    links: [
      { to: '/staff/preprints', label: 'Preprints' },
      { to: '/staff/decisions', label: 'Decisions' },
    ],
  },
  {
    heading: 'Settings',
    admin: true,
    links: [
      { to: '/staff/people', label: 'People' },
      { to: '/staff/messages', label: 'Message templates' },
      { to: '/staff/checks', label: 'Moderation checks' },
      { to: '/staff/subjects', label: 'Subjects' },
      { to: '/staff/members', label: 'Member institutions' },
    ],
  },
  {
    heading: 'Site',
    admin: true,
    links: [
      { to: '/staff/feedback', label: 'Feedback', count: 'feedback' },
      { to: '/staff/email', label: 'Email log' },
      { to: '/staff/data', label: 'Bulk data' },
      { to: '/staff/osf', label: 'OSF migration' },
    ],
  },
]

function useIsCurrent() {
  const { pathname } = useLocation()
  return (l: StaffLink) =>
    l.end ? pathname === l.to : pathname === l.to || pathname.startsWith(`${l.to}/`)
}

function StaffNav({ admin, onCollapse }: { admin: boolean; onCollapse: () => void }) {
  const isCurrent = useIsCurrent()
  const { data: counts } = useStaffSummary()
  const groups = GROUPS.filter((g) => admin || !g.admin)
  return (
    <>
      <nav
        aria-label="Staff"
        className="sticky top-[57px] hidden max-h-[calc(100vh-57px)] overflow-y-auto px-3 py-6 lg:block"
      >
        <button
          type="button"
          onClick={onCollapse}
          aria-label="Hide the staff menu"
          title="Hide the staff menu"
          className="text-muted hover:bg-brand-50 hover:text-ink float-right -mt-1.5 rounded p-1.5"
        >
          <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
        </button>
        <div className="space-y-5">
          {groups.map((g) => (
            <div key={g.heading}>
              <h2 className="text-muted px-3 pb-1.5 font-sans text-[11px] font-semibold tracking-[0.08em] uppercase">
                {g.heading}
              </h2>
              <ul className="space-y-px">
                {g.links.map((l) => {
                  const on = isCurrent(l)
                  const n = l.count && counts ? counts[l.count] : null
                  return (
                    <li key={l.to}>
                      <Link
                        to={l.to}
                        aria-current={on ? 'page' : undefined}
                        className={`flex items-center justify-between gap-2 rounded-r-sm border-l-2 px-3 py-1.5 text-sm transition-colors ${
                          on
                            ? 'border-brand-600 bg-brand-50 text-ink font-semibold'
                            : 'text-ink-soft hover:bg-brand-50/60 hover:text-ink border-transparent'
                        }`}
                      >
                        {l.label}
                        {n ? (
                          <span className="bg-brand-100 text-brand-800 rounded-full px-1.5 text-xs leading-[18px] font-semibold tabular-nums">
                            {n.toLocaleString()}
                          </span>
                        ) : null}
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </div>
        <div className="border-line text-muted mt-5 space-y-1.5 border-t px-3 pt-4 text-[13px]">
          <Link to="/about/workflow" className="hover:text-ink block">
            How moderation works
          </Link>
          <Link to="/" className="hover:text-ink block">
            Public site
          </Link>
        </div>
      </nav>

      <nav
        aria-label="Staff"
        className="border-line bg-surface flex gap-5 overflow-x-auto border-b px-4 py-2.5 sm:px-6 lg:hidden"
      >
        {groups
          .flatMap((g) => g.links)
          .map((l) => {
            const on = isCurrent(l)
            const n = l.count && counts ? counts[l.count] : null
            return (
              <Link
                key={l.to}
                to={l.to}
                aria-current={on ? 'page' : undefined}
                className={`shrink-0 text-sm whitespace-nowrap ${on ? 'text-ink font-semibold' : 'text-ink-soft'}`}
              >
                {l.label}
                {n ? <span className="text-muted ml-1 tabular-nums">{n}</span> : null}
              </Link>
            )
          })}
        <Link to="/about/workflow" className="text-muted shrink-0 text-sm whitespace-nowrap">
          How moderation works
        </Link>
      </nav>
    </>
  )
}

/** The review screens, where the manuscript wants the width: the menu starts hidden there. */
const REVIEW = /^\/staff\/(submissions|decisions)\/[^/]+$/

const NAV_KEY = 'psyarxiv:staff-menu'

/** Whether the menu is shown, remembered in this browser apart for review screens and the rest. */
function useMenuShown(review: boolean): [boolean, (shown: boolean) => void] {
  const read = (): { review: boolean; other: boolean } => {
    try {
      const v = JSON.parse(localStorage.getItem(NAV_KEY) ?? 'null') as {
        review?: boolean
        other?: boolean
      } | null
      return { review: v?.review ?? false, other: v?.other ?? true }
    } catch {
      return { review: false, other: true }
    }
  }
  const [prefs, setPrefs] = useState(read)
  const set = (shown: boolean) => {
    const next = { ...prefs, [review ? 'review' : 'other']: shown }
    setPrefs(next)
    try {
      localStorage.setItem(NAV_KEY, JSON.stringify(next))
    } catch {
      // Private windows and blocked storage: the choice lasts this visit only.
    }
  }
  return [review ? prefs.review : prefs.other, set]
}

/**
 * Wraps every /staff page. People without a staff role get the page alone, which is the
 * sign-in or "access restricted" notice from RoleGate. On wide screens the menu can be folded
 * to a thin rail; it starts folded on the review screens.
 */
export function StaffShell({ children }: { children: ReactNode }) {
  const { data: ctx } = useAppContext()
  const { pathname } = useLocation()
  const [shown, setShown] = useMenuShown(REVIEW.test(pathname))
  if (!ctx?.capabilities.isModerator) return <>{children}</>
  return (
    <StaffAreaContext.Provider value={true}>
      {/* Fills <main>, so the sidebar runs to the footer however short the page. */}
      <div
        className={`flex-1 lg:grid ${
          shown ? 'lg:grid-cols-[15rem_minmax(0,1fr)]' : 'lg:grid-cols-[3rem_minmax(0,1fr)]'
        }`}
      >
        <aside className="border-line bg-surface lg:border-r">
          {shown ? (
            <StaffNav admin={!!ctx.capabilities.isAdmin} onCollapse={() => setShown(false)} />
          ) : (
            <>
              <div className="sticky top-[57px] hidden justify-center py-5 lg:flex">
                <button
                  type="button"
                  onClick={() => setShown(true)}
                  aria-label="Show the staff menu"
                  title="Show the staff menu"
                  className="text-muted hover:bg-brand-50 hover:text-ink rounded p-1.5"
                >
                  <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <div className="lg:hidden">
                <StaffNav admin={!!ctx.capabilities.isAdmin} onCollapse={() => setShown(false)} />
              </div>
            </>
          )}
        </aside>
        <div className="min-w-0">{children}</div>
      </div>
    </StaffAreaContext.Provider>
  )
}

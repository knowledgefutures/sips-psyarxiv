/**
 * The one layout: header with navigation, a Submit button and the account menu; footer. The
 * staff area (/staff) uses it too, with the header running the full width over the staff
 * sidebar (StaffShell), so the site never feels like two products.
 */
import { LogIn, Menu, X } from 'lucide-react'
import { lazy, Suspense, useState, type CSSProperties, type ReactNode } from 'react'
import { Link, NavLink, useLocation } from 'react-router'

import { Logo } from '~/components/Logo'
import { UserMenu } from '~/components/UserMenu'
import { loginUrl, useAppContext } from '~/lib/context'

// Readers never see these, so they load only for the people who do.
const FeedbackButton = lazy(() =>
  import('~/components/FeedbackButton').then((m) => ({ default: m.FeedbackButton })),
)
const FeedbackLocator = lazy(() =>
  import('~/components/FeedbackLocator').then((m) => ({ default: m.FeedbackLocator })),
)
const StaffShell = lazy(() =>
  import('~/components/staff/StaffShell').then((m) => ({ default: m.StaffShell })),
)

/**
 * The header's links. Submit is not among them: it is the button beside them. Search is only this link, with no box in the header: the search page has the
 * filters a quick box can't offer.
 */
const NAV = [
  { to: '/search', label: 'Search' },
  { to: '/subjects', label: 'Subjects' },
  { to: '/api', label: 'API & data' },
  { to: '/news', label: 'News' },
  { to: '/about', label: 'About' },
]

/** The footer's groups use the header's words, and About has its own group. */
const FOOTER: { title: string; links: [string, string][] }[] = [
  {
    title: 'Browse',
    links: [
      ['/search', 'Search'],
      ['/subjects', 'Subjects'],
      ['/news', 'News'],
      ['/stats', 'Statistics'],
    ],
  },
  {
    title: 'Submit',
    links: [
      ['/submit', 'Submit a preprint'],
      ['/my', 'My preprints'],
      ['/about/workflow', 'How moderation works'],
    ],
  },
  {
    title: 'API & data',
    links: [
      ['/api', 'API'],
      ['/api#bulk', 'Bulk downloads'],
      ['/api/osf', 'Migrating from the OSF API'],
      ['/help/search', 'Search syntax'],
    ],
  },
  {
    title: 'About',
    links: [
      ['/about', 'About PsyArXiv'],
      ['/about/policies', 'Policies'],
      ['/about/faq', 'FAQ'],
      ['/about/accessibility', 'Accessibility'],
      ['/terms', 'Terms of service'],
      ['/privacy', 'Privacy policy'],
    ],
  },
]

function MainNav({
  items,
  className,
}: {
  items: { to: string; label: string }[]
  className: string
}) {
  return (
    <nav aria-label="Main" className={className}>
      {items.map((n) => (
        <NavLink
          key={n.to}
          to={n.to}
          className={({ isActive }) => `nav-link ${isActive ? 'is-active' : ''}`}
        >
          {n.label}
        </NavLink>
      ))}
    </nav>
  )
}

export function SiteLayout({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const { data: ctx } = useAppContext()
  const { pathname, search } = useLocation()
  const isStaff = !!ctx?.capabilities.isModerator
  const locating = /[?&]px-(feedback|note)=/.test(search)
  // Sign-in sends an unverified address back here (`failLogin`, src/worker/auth.ts).
  const unverified = new URLSearchParams(search).get('error') === 'email_unverified'
  const inStaff = pathname === '/staff' || pathname.startsWith('/staff/')
  // In the staff area the header spans the window, over the sidebar; elsewhere it keeps to the
  // site's content width.
  const bar = inStaff ? 'px-4 sm:px-6' : 'page'

  return (
    // --banner-h moves what sticks below the header (the staff sidebar, the manuscript pane)
    // down by the staging banner's height.
    <div
      className="flex min-h-screen flex-col"
      style={ctx?.staging ? ({ '--banner-h': '1.5rem' } as CSSProperties) : undefined}
    >
      <a
        href="#main"
        className="focus:bg-surface focus:text-ink sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      <header
        className="site-header sticky top-0 z-40"
        style={{ background: 'var(--header-bg)', color: 'var(--header-fg)' }}
      >
        {ctx?.staging ? (
          <div
            role="note"
            className="text-ink flex h-6 items-center justify-center bg-amber-300 px-4 text-center text-xs font-medium"
          >
            <span className="truncate">
              <strong className="font-semibold tracking-wide uppercase">Staging</strong> · A test
              copy of PsyArXiv. Emails are not sent and DOIs are test DOIs.
            </span>
          </div>
        ) : null}
        <div className={`${bar} flex items-center justify-between gap-4 py-2.5`}>
          <Link to="/" className="flex shrink-0 items-center" aria-label="PsyArXiv home">
            <Logo className="h-9 w-auto" />
          </Link>
          <div className="flex items-center gap-1.5">
            <MainNav items={NAV} className="hidden items-center gap-0.5 lg:flex" />
            <Link to="/submit" className="btn btn-accent btn-sm mx-1.5">
              Submit
            </Link>
            {isStaff ? (
              <NavLink
                to="/staff"
                // Always the filled look, as a button rather than one more nav link.
                className="nav-link is-active hidden items-center hover:bg-white/20 lg:inline-flex"
              >
                Staff
              </NavLink>
            ) : null}
            {ctx?.user ? (
              <UserMenu />
            ) : ctx ? (
              <a
                href={loginUrl(pathname)}
                className="header-signin inline-flex items-center gap-1.5 border border-current/30 px-3 py-1.5 text-sm font-medium hover:bg-white/10"
              >
                <LogIn className="h-4 w-4" /> Sign in
              </a>
            ) : null}
            <button
              className="rounded-md p-2 hover:bg-white/10 lg:hidden"
              onClick={() => setOpen((o) => !o)}
              aria-label="Toggle menu"
              aria-expanded={open}
            >
              {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {open ? (
          <nav aria-label="Main" className="border-t border-current/15 px-4 py-2 lg:hidden">
            {[...NAV, ...(isStaff ? [{ to: '/staff', label: 'Staff' }] : [])].map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                onClick={() => setOpen(false)}
                className={({ isActive }) =>
                  `block rounded-md px-3 py-2 text-sm ${isActive ? 'bg-white/15' : 'opacity-85 hover:bg-white/10'}`
                }
              >
                {n.label}
              </NavLink>
            ))}
          </nav>
        ) : null}
      </header>

      {ctx?.viewingAs && ctx.user ? (
        <ViewingAsBanner name={ctx.user.name} email={ctx.user.email} />
      ) : null}
      {unverified && (
        <div role="alert" className="border-line bg-surface border-b">
          <p className={`${bar} py-2 text-sm`}>
            You are not signed in, because the email address on your account has not been verified
            yet.{' '}
            {ctx?.accountUrl ? (
              <a className="link" href={ctx.accountUrl}>
                Verify it in your account settings
              </a>
            ) : (
              'Verify it in your account settings'
            )}
            , then sign in again.
          </p>
        </div>
      )}
      {ctx?.readOnly && (
        <div role="status" className="border-line bg-surface border-b">
          <p className={`${bar} py-2 text-sm`}>
            PsyArXiv is read-only for a short while for maintenance. Reading and downloading work;
            submitting and changes will be back soon.
          </p>
        </div>
      )}
      <main id="main" className={inStaff ? 'flex flex-1 flex-col' : 'flex-1'}>
        {inStaff ? (
          <Suspense fallback={null}>
            <StaffShell>{children}</StaffShell>
          </Suspense>
        ) : (
          children
        )}
      </main>
      <Suspense fallback={null}>
        {ctx?.capabilities.canFeedback ? <FeedbackButton /> : null}
        {locating ? <FeedbackLocator /> : null}
      </Suspense>

      <footer className="site-footer border-line bg-surface border-t">
        <div className="page text-muted py-10 text-sm">
          <div className="flex flex-col gap-8 md:flex-row md:justify-between">
            <div className="max-w-sm">
              <Logo className="text-ink h-8 w-auto" />
              <p className="mt-3 leading-relaxed">
                A free preprint service for psychology, operated by the{' '}
                <a
                  className="link"
                  href="https://improvingpsych.org/"
                  target="_blank"
                  rel="noreferrer"
                >
                  Society for the Improvement of Psychological Science
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
                .
              </p>
            </div>
            <div className="grid grid-cols-2 gap-x-10 gap-y-8 lg:grid-cols-4">
              {FOOTER.map((g) => (
                <FooterList key={g.title} title={g.title} links={g.links} />
              ))}
            </div>
          </div>
        </div>
      </footer>
    </div>
  )
}

function FooterList({ title, links }: { title: string; links: [string, string][] }) {
  return (
    <div>
      <div className="footer-heading text-ink mb-2 font-semibold">{title}</div>
      <ul className="space-y-1">
        {links.map(([to, label]) => (
          <li key={to}>
            <Link to={to} className="hover:text-brand-600">
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * While an admin views the site as someone else: loud, at the top of every page, with the
 * one way out. Nothing can be changed until it is stopped.
 */
function ViewingAsBanner({ name, email }: { name: string; email: string }) {
  const [stopping, setStopping] = useState(false)
  const stop = async () => {
    setStopping(true)
    try {
      await fetch('/api/view-as', { method: 'DELETE', credentials: 'same-origin' })
    } finally {
      window.location.assign('/staff/people')
    }
  }
  return (
    <div role="status" className="bg-accent-700 text-white">
      <div className="page flex flex-wrap items-center gap-x-4 gap-y-2 py-2 text-sm">
        <p className="min-w-0 flex-1">
          <span className="font-semibold">Viewing as {name}</span> ({email}). Read only: nothing can
          be changed until you stop.
        </p>
        <button
          type="button"
          className="shrink-0 rounded border border-white/60 px-3 py-1 font-medium hover:bg-white/15"
          onClick={() => void stop()}
          disabled={stopping}
        >
          {stopping ? 'Stopping…' : 'Stop viewing as'}
        </button>
      </div>
    </div>
  )
}

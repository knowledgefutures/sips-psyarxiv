/**
 * The one layout: header with navigation, search and the account menu; footer. Moderation and
 * admin pages use it too, with their own sub-navigation inside the page, so the site never
 * feels like two products.
 */
import { LogIn, Menu, Search, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router'

import { StyleTool } from '~/components/StyleTool'
import { UserMenu } from '~/components/UserMenu'
import { loginUrl, useAppContext } from '~/lib/context'

const NAV = [
  { to: '/search', label: 'Search' },
  { to: '/subjects', label: 'Subjects' },
  { to: '/submit', label: 'Submit' },
  { to: '/api', label: 'API & data' },
  { to: '/blog', label: 'Blog' },
  { to: '/about', label: 'About' },
]

function QuickSearch() {
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  return (
    <form
      role="search"
      className="relative hidden lg:block"
      onSubmit={(e) => {
        e.preventDefault()
        if (q.trim()) navigate(`/search?q=${encodeURIComponent(q.trim())}`)
        setQ('')
      }}
    >
      <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 opacity-60" />
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search preprints…"
        aria-label="Search preprints"
        className="w-48 rounded-full border border-current/25 bg-white/10 py-1.5 pr-3 pl-9 text-sm text-inherit transition-all placeholder:text-current placeholder:opacity-60 focus:w-60 focus:border-current/50 focus:outline-none"
      />
    </form>
  )
}

export function SiteLayout({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const { data: ctx } = useAppContext()
  const { pathname } = useLocation()
  const isModerator = ctx?.capabilities.isModerator
  const nav = [
    ...NAV,
    ...(isModerator ? [{ to: '/moderation', label: 'Moderation' }] : []),
    ...(ctx?.capabilities.isAdmin ? [{ to: '/admin', label: 'Admin' }] : []),
  ]

  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#main"
        className="focus:bg-surface focus:text-ink sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      <header
        className="sticky top-0 z-40 border-b border-black/10"
        style={{ background: 'var(--header-bg)', color: 'var(--header-fg)' }}
      >
        <div className="page flex items-center justify-between gap-4 py-2.5">
          <Link to="/" className="flex shrink-0 items-center gap-3" aria-label="PsyArXiv home">
            <img src="/brand/psyarxiv-logo.png" alt="PsyArXiv" className="h-8 w-auto" />
          </Link>

          <nav aria-label="Main" className="hidden items-center gap-0.5 md:flex">
            {nav.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                className={({ isActive }) =>
                  `rounded-md px-2.5 py-1.5 text-sm font-medium transition ${
                    isActive
                      ? 'bg-white/15 opacity-100'
                      : 'opacity-80 hover:bg-white/10 hover:opacity-100'
                  }`
                }
              >
                {n.label}
              </NavLink>
            ))}
          </nav>

          <div className="flex items-center gap-1.5">
            <QuickSearch />
            {ctx?.capabilities.isAdmin ? <StyleTool /> : null}
            {ctx?.user ? (
              <UserMenu />
            ) : ctx ? (
              <a
                href={loginUrl(pathname)}
                className="inline-flex items-center gap-1.5 rounded-md border border-current/30 px-3 py-1.5 text-sm font-medium hover:bg-white/10"
              >
                <LogIn className="h-4 w-4" /> Sign in
              </a>
            ) : null}
            <button
              className="rounded-md p-2 hover:bg-white/10 md:hidden"
              onClick={() => setOpen((o) => !o)}
              aria-label="Toggle menu"
              aria-expanded={open}
            >
              {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {open ? (
          <nav aria-label="Main" className="border-t border-current/15 px-4 py-2 md:hidden">
            {nav.map((n) => (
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

      <main id="main" className="flex-1">
        {children}
      </main>

      <footer className="border-line bg-surface border-t">
        <div className="page text-muted py-10 text-sm">
          <div className="flex flex-col gap-8 md:flex-row md:justify-between">
            <div className="max-w-sm">
              <img
                src="/brand/psyarxiv-logo.png"
                alt="PsyArXiv"
                className="bg-brand-900 h-7 w-auto rounded p-1"
              />
              <p className="mt-3 leading-relaxed">
                A free, community-led preprint service for the psychological sciences, run by the
                Society for the Improvement of Psychological Science.
              </p>
              <p className="mt-2 text-xs">
                Prototype of the new platform. PsyArXiv's live home is still{' '}
                <a className="link" href="https://osf.io/preprints/psyarxiv">
                  osf.io/preprints/psyarxiv
                </a>
                .
              </p>
            </div>
            <div className="grid grid-cols-2 gap-10 sm:grid-cols-3">
              <FooterList
                title="Explore"
                links={[
                  ['/search', 'Search'],
                  ['/subjects', 'Subjects'],
                  ['/stats', 'Statistics'],
                  ['/blog', 'Blog'],
                ]}
              />
              <FooterList
                title="Authors"
                links={[
                  ['/submit', 'Submit a preprint'],
                  ['/my', 'My preprints'],
                  ['/about/workflow', 'How moderation works'],
                  ['/about', 'About PsyArXiv'],
                ]}
              />
              <FooterList
                title="Data"
                links={[
                  ['/api', 'API'],
                  ['/api#bulk', 'Bulk downloads'],
                  ['/api/osf', 'Coming from the OSF API'],
                  ['/help/search', 'Search syntax'],
                ]}
              />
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
      <div className="text-ink mb-2 font-semibold">{title}</div>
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

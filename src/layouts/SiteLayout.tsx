/**
 * The one layout: header with navigation, search and the account menu; footer. Moderation and
 * admin pages use it too, with their own sub-navigation inside the page, so the site never
 * feels like two products.
 *
 * The header and footer arrange themselves by layout look (src/lib/look.ts): Editorial is a
 * centred masthead with the navigation under a rule; Archive a black bar with monospace
 * labels; the others one bar, styled in global.css under `[data-look]`.
 */
import { LogIn, Menu, Search, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router'

import { FeedbackButton } from '~/components/FeedbackButton'
import { FeedbackLocator } from '~/components/FeedbackLocator'
import { Logo } from '~/components/Logo'
import { StyleTool } from '~/components/StyleTool'
import { UserMenu } from '~/components/UserMenu'
import { loginUrl, useAppContext } from '~/lib/context'
import { useLook } from '~/lib/look'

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
        className="header-search w-48 border border-current/25 bg-white/10 py-1.5 pr-3 pl-9 text-sm text-inherit transition-all placeholder:text-current placeholder:opacity-60 focus:w-60 focus:border-current/50 focus:outline-none"
      />
    </form>
  )
}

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
  const { pathname } = useLocation()
  const look = useLook()
  const isModerator = ctx?.capabilities.isModerator
  const nav = [
    ...NAV,
    ...(isModerator ? [{ to: '/moderation', label: 'Moderation' }] : []),
    ...(ctx?.capabilities.isAdmin ? [{ to: '/admin', label: 'Admin' }] : []),
  ]

  const actions = (
    <div className="flex items-center gap-1.5">
      <QuickSearch />
      {/* The style tool is a desktop tool; on phones its brush would crowd the bar. */}
      {ctx?.capabilities.isAdmin ? (
        <div className="hidden sm:block">
          <StyleTool />
        </div>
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
        className="rounded-md p-2 hover:bg-white/10 md:hidden"
        onClick={() => setOpen((o) => !o)}
        aria-label="Toggle menu"
        aria-expanded={open}
      >
        {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
      </button>
    </div>
  )

  const masthead = look === 'editorial'

  return (
    <div className="flex min-h-screen flex-col">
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
        {masthead ? (
          <>
            <div className="page grid grid-cols-[1fr_auto_1fr] items-center gap-4 pt-4 pb-3">
              <div className="text-muted hidden text-xs tracking-widest uppercase md:block">
                Psychological sciences · since 2016
              </div>
              <Link to="/" aria-label="PsyArXiv home" className="justify-self-center">
                <Logo className="h-12.5 w-auto" />
              </Link>
              <div className="justify-self-end">{actions}</div>
            </div>
            <div className="border-line border-y">
              <MainNav items={nav} className="page hidden justify-center gap-7 py-2.5 md:flex" />
            </div>
          </>
        ) : (
          <div className="page flex items-center justify-between gap-4 py-2.5">
            <div className="flex items-center gap-8">
              <Link to="/" className="flex shrink-0 items-center" aria-label="PsyArXiv home">
                <Logo className={look === 'minimal' ? 'h-7 w-auto' : 'h-9 w-auto'} />
              </Link>
              {look === 'minimal' || look === 'archive' ? (
                <MainNav items={nav} className="hidden items-center gap-1 md:flex" />
              ) : null}
            </div>
            {look === 'minimal' || look === 'archive' ? null : (
              <MainNav items={nav} className="hidden items-center gap-0.5 md:flex" />
            )}
            {actions}
          </div>
        )}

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
      <FeedbackButton />
      <FeedbackLocator />

      <footer className="site-footer border-line bg-surface border-t">
        <div className="page text-muted py-10 text-sm">
          <div className="flex flex-col gap-8 md:flex-row md:justify-between">
            <div className="max-w-sm">
              <Logo className="text-ink h-8 w-auto" />
              <p className="mt-3 leading-relaxed">
                A free preprint service for the psychological sciences, operated by the{' '}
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
                title="Browse"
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
                  ['/api/osf', 'Migrating from the OSF API'],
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

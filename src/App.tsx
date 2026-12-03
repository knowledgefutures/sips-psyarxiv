/**
 * Filesystem routes: every `src/routes/**.tsx` (not `_`-prefixed) is a page, `[param]` is a
 * path parameter and `index` is the folder's root. See route-gen.ts.
 *
 * The pages a reader lands on from outside — home, search, a preprint, an author, a subject,
 * sign-in — are bundled eagerly, so the first page needs one script. Everything else loads on
 * demand: the signed-in areas (submission, the staff area) with their forms and tables, and
 * the secondary public pages (stats and its chart library, API docs, about, blog, help).
 */
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, type ComponentType } from 'react'
import { Navigate, Route, Routes, useLocation, useNavigationType } from 'react-router'

import { PageErrorBoundary } from '~/components/PageErrorBoundary'
import { Loading } from '~/components/ui'
import { SiteLayout } from '~/layouts/SiteLayout'
import { useAppContext } from '~/lib/context'
import { gaugeCounter } from '~/lib/gauge'
import { buildRoutes } from '~/route-gen'
import NotFound from '~/routes/_not-found'

type PageModule = { default: ComponentType }

const eager = import.meta.glob<PageModule>(
  [
    './routes/index.tsx',
    './routes/login.tsx',
    './routes/search.tsx',
    './routes/preprint/**/[!_]*.tsx',
    './routes/authors/**/[!_]*.tsx',
    './routes/subjects/**/[!_]*.tsx',
  ],
  { eager: true },
)
const onDemand = import.meta.glob<PageModule>([
  './routes/**/[!_]*.tsx',
  '!./routes/index.tsx',
  '!./routes/login.tsx',
  '!./routes/search.tsx',
  '!./routes/preprint/**',
  '!./routes/authors/**',
  '!./routes/subjects/**',
])

const pages: Record<string, ComponentType> = {
  ...Object.fromEntries(Object.entries(eager).map(([path, m]) => [path, m.default])),
  ...Object.fromEntries(Object.entries(onDemand).map(([path, load]) => [path, lazy(load)])),
}
const routes = buildRoutes(pages)

export { routes }

/**
 * A new page starts at the top, instantly. So does a new page of results (`?page=` changes);
 * other query changes — ticking a filter, changing the sort — keep the reader's place. Back and
 * forward are left to the browser, and a `#fragment` is left to the page that has it.
 */
function ScrollToTop() {
  const { pathname, search, hash } = useLocation()
  const navigationType = useNavigationType()
  const page = new URLSearchParams(search).get('page') ?? '1'
  useLayoutEffect(() => {
    if (navigationType !== 'POP' && !hash) {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
    }
    // Only a change of page scrolls; the type and hash are read at that moment, not watched.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, page])
  return null
}

/**
 * Once the first page is up and the browser is idle, fetch the code for the signed-in areas
 * this person can use, so their first visit to Submit or the staff area doesn't wait on a
 * download. Readers who aren't signed in fetch nothing extra. For staff, only the pages of the
 * daily moderation work: the admin pages (OSF import, feedback, people, …) and their charts load
 * when opened, which kept a moderator's home page from fetching ~0.7 MB it never showed.
 */
function usePrefetchAreas() {
  const { data: ctx } = useAppContext()
  const signedIn = !!ctx?.user
  const moderator = !!ctx?.capabilities.isModerator
  useEffect(() => {
    if (!signedIn) return
    const prefixes = ['./routes/submit', './routes/my', './routes/account']
    if (moderator) {
      prefixes.push(
        './routes/staff/index',
        './routes/staff/submissions',
        './routes/staff/preprints',
        './routes/staff/withdrawals',
        './routes/staff/decisions',
      )
    }
    const run = () => {
      for (const [path, load] of Object.entries(onDemand)) {
        if (prefixes.some((p) => path.startsWith(p))) void load()
      }
    }
    const w = window as Window & { requestIdleCallback?: (cb: () => void) => number }
    if (w.requestIdleCallback) {
      w.requestIdleCallback(run)
      return
    }
    const t = window.setTimeout(run, 1500)
    return () => window.clearTimeout(t)
  }, [signedIn, moderator])
}

/** Gauge counts readers' pages: the first when its script loads, then one view per route change. */
function useGauge() {
  const src = useAppContext().data?.gaugeScript ?? null
  const { pathname } = useLocation()
  const count = useMemo(() => (src ? gaugeCounter(src) : null), [src])
  useEffect(() => {
    count?.(pathname)
  }, [count, pathname])
}

/**
 * Moderation and Admin became one staff area under /staff. Links in sent emails and bookmarks
 * still point at the old paths, so each maps to its new home.
 */
function staffPathFor(old: string): string {
  const rules: [RegExp, string][] = [
    [/^\/moderation\/preprint\/(.+)$/, '/staff/preprints/$1'],
    [/^\/moderation\/history(\/.*)?$/, '/staff/decisions$1'],
    [/^\/moderation\/withdrawals(\/.*)?$/, '/staff/withdrawals$1'],
    [/^\/moderation(\/.*)?$/, '/staff/submissions$1'],
    [/^\/admin(\/.*)?$/, '/staff$1'],
  ]
  for (const [re, to] of rules) if (re.test(old)) return old.replace(re, to)
  return '/staff'
}

function OldStaffPath() {
  const { pathname, search, hash } = useLocation()
  return <Navigate replace to={`${staffPathFor(pathname.replace(/\/$/, ''))}${search}${hash}`} />
}

/** The blog became News; old /blog links keep working. */
function OldBlogPath() {
  const { pathname, search, hash } = useLocation()
  return <Navigate replace to={`${pathname.replace(/^\/blog/, '/news')}${search}${hash}`} />
}

function PageFallback() {
  return (
    <div className="page py-10">
      <Loading label="Loading page" />
    </div>
  )
}

export default function App() {
  usePrefetchAreas()
  useGauge()
  const { pathname } = useLocation()
  return (
    <SiteLayout>
      <PageErrorBoundary key={pathname}>
        <Suspense fallback={<PageFallback />}>
          <ScrollToTop />
          <Routes>
            {routes.map((r) => {
              const Page = pages[r.filePath]
              return Page ? <Route key={r.path} path={r.path} element={<Page />} /> : null
            })}
            <Route path="/moderation/*" element={<OldStaffPath />} />
            <Route path="/admin/*" element={<OldStaffPath />} />
            <Route path="/beta/updates" element={<Navigate replace to="/feedback/updates" />} />
            {/* The server redirects these too; these catch links followed inside the app. */}
            <Route path="/faq" element={<Navigate replace to="/about/faq" />} />
            <Route path="/faqs" element={<Navigate replace to="/about/faq" />} />
            <Route path="/policies" element={<Navigate replace to="/about/policies" />} />
            <Route path="/blog/*" element={<OldBlogPath />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </PageErrorBoundary>
    </SiteLayout>
  )
}

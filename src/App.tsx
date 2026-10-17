/**
 * Filesystem routes: every `src/routes/**.tsx` (not `_`-prefixed) is a page, `[param]` is a
 * path parameter and `index` is the folder's root. See route-gen.ts.
 *
 * The pages a reader lands on from outside — home, search, a preprint, an author, a subject,
 * sign-in — are bundled eagerly, so the first page needs one script. Everything else loads on
 * demand: the signed-in areas (submission, moderation, admin) with their forms and tables, and
 * the secondary public pages (stats and its chart library, API docs, about, blog, help).
 */
import { lazy, Suspense, useLayoutEffect, type ComponentType } from 'react'
import { Route, Routes, useLocation, useNavigationType } from 'react-router'

import { SiteLayout } from '~/layouts/SiteLayout'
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
 * A new page starts at the top. Back and forward are left to the browser, and a `#fragment`
 * is left to the page that has it.
 */
function ScrollToTop() {
  const { pathname, hash } = useLocation()
  const navigationType = useNavigationType()
  useLayoutEffect(() => {
    // 'instant': a new page appears at its top, it isn't scrolled to.
    if (navigationType !== 'POP' && !hash) window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
    // Only a change of page scrolls; the type and hash are read at that moment, not watched.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname])
  return null
}

function PageFallback() {
  return <div className="page text-muted py-16 text-sm">Loading…</div>
}

export default function App() {
  return (
    <SiteLayout>
      <Suspense fallback={<PageFallback />}>
        <ScrollToTop />
        <Routes>
          {routes.map((r) => {
            const Page = pages[r.filePath]
            return Page ? <Route key={r.path} path={r.path} element={<Page />} /> : null
          })}
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </SiteLayout>
  )
}

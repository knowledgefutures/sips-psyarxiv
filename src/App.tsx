/**
 * Filesystem routes: every `src/routes/**.tsx` (not `_`-prefixed) is a page, `[param]` is a
 * path parameter and `index` is the folder's root. See route-gen.ts.
 *
 * Reading pages are bundled eagerly, so a reader's first page needs one script. The signed-in
 * parts (submission, moderation, admin) load on demand: they carry the forms and tables a
 * reader never needs.
 */
import { lazy, Suspense, useLayoutEffect, type ComponentType } from 'react'
import { Route, Routes, useLocation, useNavigationType } from 'react-router'

import { SiteLayout } from '~/layouts/SiteLayout'
import { buildRoutes } from '~/route-gen'
import NotFound from '~/routes/_not-found'

type PageModule = { default: ComponentType }

const eager = import.meta.glob<PageModule>(
  [
    './routes/**/[!_]*.tsx',
    '!./routes/submit/**',
    '!./routes/submit.tsx',
    '!./routes/my/**',
    '!./routes/moderation/**',
    '!./routes/moderation.tsx',
    '!./routes/admin/**',
    '!./routes/admin.tsx',
    '!./routes/account/**',
    '!./routes/account.tsx',
  ],
  { eager: true },
)
const onDemand = import.meta.glob<PageModule>([
  './routes/submit/**/[!_]*.tsx',
  './routes/submit.tsx',
  './routes/my/**/[!_]*.tsx',
  './routes/moderation/**/[!_]*.tsx',
  './routes/moderation.tsx',
  './routes/admin/**/[!_]*.tsx',
  './routes/admin.tsx',
  './routes/account/**/[!_]*.tsx',
  './routes/account.tsx',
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
    if (navigationType !== 'POP' && !hash) window.scrollTo(0, 0)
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

/**
 * What search engines may crawl and index.
 *
 * Only production on APP_URL's host, with `INDEXING=on`, is indexed. Everything else (staging,
 * production before the cutover, the console's own hostnames, workers.dev) answers robots.txt
 * with `Disallow: /` and sends `X-Robots-Tag: noindex, nofollow` on every response, so a page
 * a crawler reaches anyway (through a link elsewhere) is still kept out of the index.
 *
 * When indexed, crawlers may fetch the public API: Google renders the SPA, and the search,
 * author, subject and news pages draw from `/api/v1`. The API's answers carry `noindex`, so they
 * are fetched for rendering but not listed. Exports and bulk dumps are disallowed: they are
 * links on the search page, and each is up to a thousand records.
 */
import { Hono, type MiddlewareHandler } from 'hono'

import type { AppEnv, WorkerEnv } from './env'
import { onCanonicalHost } from './hosting'

/** Signed-in areas: never indexed, and not worth a crawler's time. */
const PRIVATE = ['/staff', '/moderation', '/admin', '/my', '/account', '/feedback', '/login']
/** `/submit` itself explains submitting; a submission in progress (`/submit/<id>`) is private. */
const PRIVATE_PREFIXES = ['/auth/', '/submit/']

export function isIndexable(env: Pick<WorkerEnv, 'APP_URL' | 'INDEXING'>, url: string): boolean {
  return env.INDEXING === 'on' && onCanonicalHost(env, url)
}

function isPrivatePath(path: string): boolean {
  return (
    PRIVATE.some((p) => path === p || path.startsWith(`${p}/`)) ||
    PRIVATE_PREFIXES.some((p) => path.startsWith(p))
  )
}

export function robotsTxt(env: Pick<WorkerEnv, 'APP_URL' | 'INDEXING'>, url: string): string {
  if (!isIndexable(env, url)) return 'User-agent: *\nDisallow: /\n'
  return [
    'User-agent: *',
    'Allow: /',
    // Search results: an endless set of addresses (each keyword on a preprint links to one),
    // each costing two uncached reads to render. /search itself stays.
    'Disallow: /search?',
    'Disallow: /api/',
    'Allow: /api/v1/',
    'Allow: /api/osf',
    'Disallow: /api/v1/*format=',
    'Disallow: /api/v1/dumps/',
    ...[...PRIVATE, ...PRIVATE_PREFIXES].map((p) => `Disallow: ${p}`),
    '',
    `Sitemap: ${env.APP_URL}/sitemap.xml`,
    '',
  ].join('\n')
}

/**
 * `X-Robots-Tag` on every response: `noindex, nofollow` wherever the site is not indexed, and on
 * the indexed site for the signed-in areas and the API's JSON. Pages, PDFs and images on the
 * indexed site carry none.
 */
export const robotsHeader: MiddlewareHandler<AppEnv> = async (c, next) => {
  await next()
  const path = c.req.path
  let tag: string | null = null
  if (!isIndexable(c.env, c.req.url)) tag = 'noindex, nofollow'
  else if (isPrivatePath(path)) tag = 'noindex, nofollow'
  else if (path.startsWith('/api/')) tag = 'noindex'
  if (!tag) return
  // A response passed through from fetch or the cache has immutable headers: copy it first.
  const res = new Response(c.res.body, c.res)
  res.headers.set('X-Robots-Tag', tag)
  c.res = undefined
  c.res = res
}

export const robots = new Hono<AppEnv>().get('/robots.txt', (c) =>
  c.text(robotsTxt(c.env, c.req.url)),
)

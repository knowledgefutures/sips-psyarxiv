/**
 * Where the site answers and whether it takes writes.
 *
 * The console serves an environment at its `domains` and at a hostname of its own
 * (`sips-psyarxiv.kfutures.org` for production). Pages reached at any host but `APP_URL`'s
 * move there, and robots.txt shuts every other host out, so search engines see one site.
 *
 * `READ_ONLY=1` is for moving the database: reading
 * works, every write through the API answers 503, the cron does nothing, and the page says
 * why. The two rebuilds a move needs still run: they derive from what was loaded, and only
 * admins reach them. What is written to the old database in that window is not carried over.
 */
import type { MiddlewareHandler } from 'hono'

import type { AppEnv, WorkerEnv } from './env'

export function isReadOnly(env: Pick<WorkerEnv, 'READ_ONLY'>): boolean {
  return env.READ_ONLY === '1'
}

/**
 * The staging environment, by `APP_URL`'s host: `staging.psyarxiv.org`, or the console's own
 * `staging-<account>-<project>.kfutures.org`. The page carries a banner saying so.
 */
export function isStaging(env: Pick<WorkerEnv, 'APP_URL'>): boolean {
  try {
    return /^staging[.-]/.test(new URL(env.APP_URL).hostname)
  } catch {
    return false
  }
}

/** True when this request came to `APP_URL`'s host (or to a local one). */
export function onCanonicalHost(env: Pick<WorkerEnv, 'APP_URL'>, url: string): boolean {
  const host = new URL(url).hostname
  if (host === 'localhost' || host === '127.0.0.1') return true
  try {
    return host === new URL(env.APP_URL).hostname
  } catch {
    return true
  }
}

/**
 * Not pages: the rest of the API, assets, robots and sitemaps answer at any host (the public
 * API and files move, below), and sign-in finishes where it started. Signing in starts at APP_URL's host, though: the callback goes
 * there, and the cookie that checks it must be on the same host.
 */
const NOT_PAGE = /^\/(api|files|assets|auth|sitemaps)\/|^\/(robots\.txt|sitemap\.xml)$/

function isPage(path: string): boolean {
  return path === '/auth/login' || !NOT_PAGE.test(path)
}

/**
 * What anyone may read in bulk: the public API, manuscripts and share images. They move to
 * APP_URL's host as pages do. The zone's rate limits are on that host; the console's own
 * hostname is in another zone, so the same reads there went uncounted.
 */
const PUBLIC_READS = /^\/(api\/v1|files|og)\/|^\/preprint\/[^/]+\/v[\d.]+\.pdf$/

export const canonicalRedirect: MiddlewareHandler<AppEnv> = async (c, next) => {
  const read = c.req.method === 'GET' || c.req.method === 'HEAD'
  if (!read || onCanonicalHost(c.env, c.req.url)) return next()
  const from = new URL(c.req.url)
  const to = `${c.env.APP_URL}${from.pathname}${from.search}`
  if (PUBLIC_READS.test(c.req.path)) {
    // 308 keeps the method; a script on another site follows it only if it may read the answer.
    return c.body(null, 308, { Location: to, 'Access-Control-Allow-Origin': '*' })
  }
  return isPage(c.req.path) ? c.redirect(to, 301) : next()
}

const WRITES = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])
/** Staff → Bulk data's rebuilds: the search index and the yearly dumps. */
const REBUILDS = /^\/api\/admin\/(search-index$|dumps\/\d{4}$)/

export const readOnlyGuard: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!isReadOnly(c.env) || !WRITES.has(c.req.method) || REBUILDS.test(c.req.path)) return next()
  // The page's view counts are dropped quietly, as any malformed report is.
  if (c.req.path === '/api/usage') return c.body(null, 204)
  return c.json(
    {
      error: 'PsyArXiv is read-only for a short while for maintenance. Please try again soon.',
      statusCode: 503,
    },
    503,
    { 'Retry-After': '900' },
  )
}

/**
 * PsyArXiv — Worker entry point.
 *
 * D1 holds the catalog and the workflow, the file store (kf/storage@1) the manuscripts and bulk
 * dumps. The React
 * SPA is served from Workers Static Assets; only the paths in `run_worker_first` reach this
 * Worker (see wrangler.jsonc).
 *
 * Assembly only: auth, session resolution, route mounts and the error handlers. Handlers live
 * under routes/, access rules in middleware.ts.
 */
import { whistle } from '@knowledgefutures/sdk/whistle'
import { Hono, type MiddlewareHandler } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { cors } from 'hono/cors'

import { MAX_NEWS_IMAGE_BYTES } from '~/shared/news'

import {
  clearSession,
  completeLogin,
  devLogin,
  keepSession,
  safeReturnTo,
  startLogin,
} from './auth'
import { refreshCatalogAggregates } from './catalog/refresh'
import { readReplica } from './db'
import { doiStatus } from './dois/status'
import { doiDeps, sendDoisSoon, sweepDois } from './dois/sync'
import { receiveDoiEvent } from './dois/webhook'
import type { AppEnv, WorkerEnv } from './env'
import { handOverFeedback, RELAY_PATH, receiveRelayedFeedback } from './feedback'
import { MAX_UPLOAD_BYTES, serveFile, serveOsfCopy } from './files'
import { canonicalRedirect, isReadOnly, readOnlyGuard } from './hosting'
import { HttpError } from './http'
import { d1Session, loadUser } from './middleware'
import { mirrorBatch } from './mirror'
import { syncFromOsf } from './osf-sync'
import { siteImageTags } from './page-head'
import { robots, robotsHeader } from './robots'
import { adminRoutes } from './routes/admin'
import { CONNECTABLE, type Connectable, connectLoginUrl, context } from './routes/context'
import { meRoutes } from './routes/me'
import { moderationRoutes } from './routes/moderation'
import { serveNewsImage } from './routes/news'
import { og } from './routes/og'
import { pages } from './routes/pages'
import { sitemap } from './routes/sitemap'
import { submissionRoutes } from './routes/submissions'
import { v1 } from './routes/v1'
import { fromOwnPage, recordUsage, refreshUsage } from './usage'
import { stopViewAs, viewAs } from './view-as'

const app = new Hono<AppEnv>()

/** Never framed by another site; no address beyond the origin sent onward; HTTPS from now on. */
export const PAGE_HEADERS: Record<string, string> = {
  'Content-Security-Policy': "frame-ancestors 'self'",
  'X-Frame-Options': 'SAMEORIGIN',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Strict-Transport-Security': 'max-age=31536000',
}

const pageHeaders: MiddlewareHandler<AppEnv> = async (c, next) => {
  await next()
  const html = (c.res.headers.get('content-type') ?? '').startsWith('text/html')
  const cache = html ? undefined : staticCacheControl(c.req.path, c.res.status)
  if (!html && !cache) return
  if (html && c.res.headers.has('Content-Security-Policy')) return
  // A response passed through from fetch has immutable headers: copy it first.
  const res = new Response(c.res.body, c.res)
  if (html) for (const [k, v] of Object.entries(PAGE_HEADERS)) res.headers.set(k, v)
  else res.headers.set('X-Content-Type-Options', 'nosniff')
  if (cache) res.headers.set('Cache-Control', cache)
  // Hono's setter copies the old response's headers onto the new one, which would put the
  // static files' own Cache-Control back: clear it first.
  c.res = undefined
  c.res = res
}

/**
 * Cache lifetimes for static files. `run_worker_first` now keeps these paths from the Worker and
 * public/_headers sets the same lifetimes; this stays in step with it. Vite fingerprints
 * /assets, so those never change; index.html keeps the default (revalidate every time), so a
 * deploy reaches readers at once.
 */
export function staticCacheControl(path: string, status: number): string | undefined {
  if (status !== 200) return undefined
  if (path.startsWith('/assets/')) return 'public, max-age=31536000, immutable'
  if (/^\/(brand|images|cc)\//.test(path)) return 'public, max-age=604800'
  return undefined
}

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

/**
 * The session cookie is SameSite=Lax, which still lets a page on another psyarxiv.org
 * subdomain write with it. A browser names the page's origin on every write; one that isn't
 * this site's is refused. Server-to-server calls (Doily's webhook, the feedback relay) send
 * no Origin and are checked by their own secrets.
 */
export const sameOriginWrites: MiddlewareHandler<AppEnv> = async (c, next) => {
  const origin = c.req.header('Origin')
  if (WRITE_METHODS.has(c.req.method) && origin && origin !== new URL(c.req.url).origin) {
    throw new HttpError(403, 'Requests from other sites are not accepted.')
  }
  return next()
}

const MB = 1024 * 1024

/**
 * The largest body each API write may carry, refused by `Content-Length` before any of it is
 * read. The handlers check sizes too, but only after the whole body is in memory, and an
 * isolate has 128 MB for every request it is serving. The first pattern that matches decides.
 */
const BODY_LIMITS: [RegExp, number][] = [
  // A manuscript, with room for the form around it.
  [/^\/api\/submissions\/[^/]+\/file$/, MAX_UPLOAD_BYTES + MB],
  [/^\/api\/admin\/news\/images$/, MAX_NEWS_IMAGE_BYTES + MB],
  // A note with a screenshot as a data URL (feedback.ts caps it at 5.5 MB).
  [/^\/api\/me\/feedback$/, 6 * MB],
  [/^\/api\//, MB],
]

export function bodyLimitFor(path: string): number {
  return BODY_LIMITS.find(([pattern]) => pattern.test(path))?.[1] ?? MB
}

const tooLarge = () => {
  throw new HttpError(413, 'That is more than this request can carry.')
}

const apiBodyLimit: MiddlewareHandler<AppEnv> = (c, next) =>
  WRITE_METHODS.has(c.req.method)
    ? bodyLimit({ maxSize: bodyLimitFor(c.req.path), onError: tooLarge })(c, next)
    : next()

/** Where Doily posts deposit events: `webhook` under kf/doily@1 in kf.project.jsonc. */
const DOI_EVENTS = '/api/doi-events'

// Denied requests and admin writes to Whistle (kf/whistle@1); errors reach it from the tail.
app.use('*', whistle())
// Security headers on every page, cache lifetimes on static files.
app.use('*', pageHeaders)
// Kept out of search engines everywhere but the indexed production host (robots.ts).
app.use('*', robotsHeader)
// The console also serves production at its own hostname: pages there move to APP_URL's.
app.use('*', canonicalRedirect)
// One D1 session per request, reads after the first from the nearest replica (middleware.ts).
app.use('*', d1Session)
// During a move between databases, nothing is written (READ_ONLY=1).
app.use('/api/*', readOnlyGuard)
app.use('/api/*', sameOriginWrites)
app.use('/api/*', apiBodyLimit)

// --- Auth ---

app.get('/auth/login', startLogin)
app.get('/auth/callback', completeLogin)
app.get('/auth/dev-login', devLogin)
/**
 * Connect a login on KF and come back to `returnTo` (a path here): `/auth/connect/orcid` from
 * the submission form, where submitting needs a verified ORCID.
 */
app.get('/auth/connect/:provider', (c) => {
  const provider = c.req.param('provider') as Connectable
  if (!CONNECTABLE.includes(provider)) return c.notFound()
  return c.redirect(connectLoginUrl(c.env, provider, safeReturnTo(c.req.query('returnTo'))), 302)
})
app.get('/auth/logout', (c) => {
  clearSession(c)
  return c.redirect('/', 302)
})

/**
 * Resolve the session on every API and file request, but require nothing here: reading is
 * anonymous, so the floor is set per route by `requireUser` / `requireRole`.
 */
app.use('/api/*', (c, next) =>
  // The public API answers the same for everyone and is edge-cached; resolving the session
  // there would cost a D1 round trip per call for nothing.
  c.req.path.startsWith('/api/v1') ||
  c.req.path === DOI_EVENTS ||
  c.req.path.startsWith(RELAY_PATH) ||
  c.req.path.startsWith('/api/dois/')
    ? next()
    : loadUser(c, next),
)
// Signed-in use of the site renews the session, so only time away signs someone out.
app.use('/api/*', keepSession)
// An admin viewing as someone else sees their pages, read only.
app.use('/api/*', viewAs)
app.delete('/api/view-as', async (c) => {
  await stopViewAs(c)
  return c.json({ ok: true })
})
/**
 * Manuscripts are readable from any origin, like the API, so a tool hosted elsewhere can fetch
 * a PDF in the browser. A wildcard origin never carries cookies, so cross-origin reads see only
 * what a signed-out reader sees. Before loadUser, so a preflight costs no D1 read.
 */
app.use(
  '/files/*',
  cors({
    origin: '*',
    allowMethods: ['GET', 'HEAD', 'OPTIONS'],
    allowHeaders: ['Range'],
    exposeHeaders: [
      'Content-Disposition',
      'Content-Length',
      'Content-Range',
      'Accept-Ranges',
      'ETag',
    ],
    maxAge: 86400,
  }),
)
app.use('/files/*', loadUser)
app.use('/files/*', viewAs)
// A blocked account reads files as a signed-out reader does: only `requireUser` and
// `requireRole` refuse one, and file routes run neither.
app.use('/files/*', (c, next) => {
  if (c.get('user')?.status === 'blocked') c.set('user', undefined as never)
  return next()
})

app.get('/api/health', (c) => c.json({ ok: true }))
/**
 * Where a read is answered from: the data center that ran this request, and the D1 region that
 * answered a query through a replica session. A check that read replication is serving readers
 * near them rather than the primary.
 */
app.get('/api/health/db', async (c) => {
  const r = await readReplica(c.env).DB.prepare('SELECT 1 AS ok').all()
  const meta = r.meta as unknown as Record<string, unknown>
  const cf = (c.req.raw as { cf?: { colo?: string } }).cf
  return c.json(
    {
      colo: cf?.colo ?? null,
      servedByRegion: meta['served_by_region'] ?? null,
      servedByPrimary: meta['served_by_primary'] ?? null,
      durationMs: meta['duration'] ?? null,
    },
    200,
    { 'Cache-Control': 'no-store' },
  )
})

/** Doily's deposit events: a version's DOI registered or refused (dois/webhook.ts). */
app.post(DOI_EVENTS, async (c) => {
  const { response, applied } = await receiveDoiEvent(
    c.req.raw,
    c.env.KF_DOILY_WEBHOOK_SECRET,
    doiDeps(c.env),
  )
  if (applied?.resend) sendDoisSoon(c.env, c.executionCtx, applied.resend)
  return response
})

/** The feedback relay (feedback.ts): production collects staging's notes by one-time token. */
app.post(RELAY_PATH, receiveRelayedFeedback)
app.get(`${RELAY_PATH}/:token`, handOverFeedback)

/** A preprint's version DOIs as they stand, for pages waiting on one (dois/status.ts). */
app.get('/api/dois/:id', async (c) => {
  const id = c.req.param('id')
  if (!/^[0-9a-z]{5,12}$/.test(id)) throw new HttpError(404, 'No such preprint')
  const status = await doiStatus(c.env, doiDeps(c.env), c.executionCtx, id)
  return c.json(status, 200, { 'Cache-Control': 'no-store' })
})

/**
 * A preprint page was shown: `{ preprint, version }`, sent by the page once it renders
 * (usage.ts). Answers 204 whatever happens; a malformed report is dropped, and so is one that
 * didn't come from this site's own pages, so another site can't count its visitors here.
 */
app.post('/api/usage', async (c) => {
  if (!fromOwnPage(c.req.header('Origin'), c.req.header('Sec-Fetch-Site'), c.req.url)) {
    return c.body(null, 204)
  }
  const body = (await c.req.json().catch(() => null)) as {
    preprint?: unknown
    version?: unknown
  } | null
  const preprintId = typeof body?.preprint === 'string' ? body.preprint : ''
  const version = typeof body?.version === 'number' ? body.version : 0
  if (
    /^[0-9a-z]{5,12}$/.test(preprintId) &&
    Number.isInteger(version) &&
    version >= 1 &&
    version < 1000
  ) {
    recordUsage(c, { preprintId, version, kind: 'view' })
  }
  return c.body(null, 204)
})

/**
 * Hashed assets. Static assets answer a missing path with the SPA shell (200, text/html) —
 * and everything under /assets is marked immutable (`staticCacheControl`) — so a page from before a deploy
 * asking for a chunk that no longer exists would cache HTML as JavaScript for a year and
 * break until the reader cleared their cache. Missing assets get a real, uncached 404.
 * Not reached while `run_worker_first` skips /assets (wrangler.jsonc).
 */
app.get('/assets/*', async (c) => {
  const res = await c.env.ASSETS.fetch(c.req.raw)
  if (res.ok && (res.headers.get('content-type') ?? '').includes('text/html')) {
    return new Response('Not found', {
      status: 404,
      headers: { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain' },
    })
  }
  return res
})

// --- Files ---

app.get('/files/osf/:version/:rev/:name?', serveOsfCopy)
app.get('/files/news/:name', serveNewsImage)
app.get('/files/:hash/:name?', serveFile)

// --- API ---

app.route('/api/v1', v1)
app.route('/api/context', context)
app.route('/api/me', meRoutes)
app.route('/api/submissions', submissionRoutes)
app.route('/api/moderation', moderationRoutes)
app.route('/api/admin', adminRoutes)

/** Citation metadata for preprint pages; robots.txt and sitemaps. Falls through to the SPA shell. */
app.route('/', pages)
app.route('/', og)
app.route('/', robots)
app.route('/', sitemap)

app.notFound(async (c) => {
  // /api/* reaches the Worker first, but /api (the docs) and /api/osf are SPA pages: only the
  // real API prefixes answer JSON.
  if (
    /^\/api\/(v1|context|me|submissions|moderation|admin|health|usage|doi-events|dois)(\/|$)/.test(
      c.req.path,
    )
  ) {
    return c.json(
      { error: `No such API route: ${c.req.method} ${c.req.path}`, statusCode: 404 },
      404,
    )
  }
  // Static files, and the SPA shell for any other path (the SPA renders its own 404). The shell
  // gets the site's share image, whose address needs the host (page-head.ts).
  const res = await c.env.ASSETS.fetch(c.req.raw)
  if (!res.headers.get('Content-Type')?.startsWith('text/html')) return res
  return new HTMLRewriter()
    .on('head', {
      element(el) {
        el.append(`\n    ${siteImageTags(c.env.APP_URL)}\n`, { html: true })
      },
    })
    .transform(res)
})

/** One place the error shape is decided. `HttpError` is deliberate; anything else is a bug. */
app.onError((err, c) => {
  if (err instanceof HttpError) {
    return c.json({ error: err.message, statusCode: err.status, ...err.extra }, err.status)
  }
  // The message of an unexpected error is for us, not the reader: a failed query names tables
  // and carries the submitted values. The reader gets a plain sentence, and the page can show
  // a reference and a short cause under "Technical details" for a support email.
  const ref = crypto.randomUUID().slice(0, 8)
  console.error(`[psyarxiv] unhandled ${ref}`, err)
  return c.json(
    {
      error: 'Something went wrong on our side. Please try again.',
      statusCode: 500,
      ref,
      detail: technicalDetail(err),
    },
    500,
  )
})

/** A failed query's cause without its SQL and values: "UNIQUE constraint failed: …". */
function technicalDetail(err: Error): string {
  const cause = err.cause instanceof Error ? err.cause.message : ''
  const text = (cause || err.message).replace(/^Failed query:[\s\S]*$/, 'Database query failed')
  return text
    .replace(/\bparams:[\s\S]*$/, '')
    .trim()
    .slice(0, 200)
}

export default {
  fetch: app.fetch,
  // Each minute: copy a batch of OSF manuscripts into the file store (mirror.ts), bring in what
  // changed on OSF (osf-sync.ts), recompute
  // the stored catalog counts that are due (catalog/aggregates.ts), and ask Doily about
  // queued version DOIs (dois/sync.ts). Every ten: roll up views and downloads (usage.ts),
  // and send version DOIs that never reached Doily. Nothing while the site is read-only.
  scheduled: (event, env, ctx) => {
    if (isReadOnly(env)) return
    ctx.waitUntil(mirrorBatch(env))
    ctx.waitUntil(syncFromOsf(env))
    ctx.waitUntil(refreshCatalogAggregates(env))
    ctx.waitUntil(refreshUsage(env, new Date(event.scheduledTime)))
    ctx.waitUntil(sweepDois(env, new Date(event.scheduledTime)))
  },
} satisfies ExportedHandler<WorkerEnv>

/**
 * Edge caching for catalog reads: stale-while-revalidate on top of the Workers Cache API.
 *
 * The Cache API keeps a copy per Cloudflare data center. A plain TTL means every visit after
 * the TTL lapses waits for D1 — on a quiet colo, that's most visits. Instead each stored copy
 * carries the time it was computed, and:
 *
 *  - younger than `fresh`: served as is;
 *  - older than `fresh` but younger than `stale`: served immediately, and recomputed in the
 *    background (`waitUntil`), so the next visitor gets the new copy;
 *  - older than `stale`, or absent: computed now, then stored.
 *
 * So a reader almost never waits on the database, and a change in the catalog (an accepted
 * preprint, a withdrawal) reaches every colo within `fresh` seconds of the next visit there.
 * The colo where a moderator acted is purged immediately (`purge`), so they see their change.
 *
 * Keys are the normalized URL (sorted parameters, the canonical host), so `?a=1&b=2` and
 * `?b=2&a=1` share one entry, and the workers.dev and custom hostnames do too.
 *
 * Browsers get their own short `max-age` with `stale-while-revalidate`, written onto every
 * response, cache hit or not: the zone's Browser Cache TTL would otherwise stretch a cached
 * copy to hours.
 */
import type { Context } from 'hono'

import type { AppEnv, WorkerEnv } from './env'

export interface CachePolicy {
  /** Seconds a copy is served without a background refresh. */
  fresh: number
  /** Seconds a copy may be served at all (refreshing in the background past `fresh`). */
  stale: number
  /** Browser `max-age`, seconds. */
  browser: number
}

export const POLICIES = {
  /** Search results, listings, stats: change whenever a moderator accepts something. */
  list: { fresh: 60, stale: 86_400, browser: 30 },
  /** One preprint, one author: change rarely. */
  record: { fresh: 300, stale: 86_400, browser: 60 },
  /** Taxonomy, licenses, dumps: change when an admin edits them. */
  reference: { fresh: 900, stale: 7 * 86_400, browser: 300 },
} satisfies Record<string, CachePolicy>

const STORED_AT = 'X-Edge-Stored-At'

function cache(): Cache {
  return (caches as unknown as { default: Cache }).default
}

/** The cache key for a URL: canonical host, sorted non-empty parameters. */
export function cacheKey(env: Pick<WorkerEnv, 'APP_URL'>, url: string | URL): Request {
  const u = new URL(url)
  const canonical = new URL(env.APP_URL)
  u.protocol = canonical.protocol
  u.host = canonical.host
  const params = [...u.searchParams.entries()]
    .filter(([, v]) => v !== '')
    .sort(([a, x], [b, y]) => a.localeCompare(b) || x.localeCompare(y))
  u.search = new URLSearchParams(params).toString()
  u.hash = ''
  return new Request(u.toString(), { method: 'GET' })
}

function withBrowserHeaders(res: Response, policy: CachePolicy, state: string, age: number) {
  const out = new Response(res.body, res)
  out.headers.set(
    'Cache-Control',
    `public, max-age=${policy.browser}, stale-while-revalidate=${policy.fresh * 4}`,
  )
  out.headers.set('X-Cache', state)
  out.headers.set('X-Cache-Age', String(Math.max(0, Math.round(age))))
  out.headers.delete(STORED_AT)
  return out
}

/** Recomputes already in flight in this isolate, so a burst of stale hits refreshes once. */
const inflight = new Map<string, Promise<void>>()

async function store(key: Request, res: Response, policy: CachePolicy): Promise<void> {
  const copy = new Response(res.body, res)
  copy.headers.set('Cache-Control', `public, max-age=${policy.stale}`)
  copy.headers.set(STORED_AT, String(Date.now()))
  copy.headers.delete('Set-Cookie')
  await cache().put(key, copy)
}

/**
 * Serve `compute()` through the edge cache. Only 200s are stored. `keyUrl` defaults to the
 * request URL; pass one to share an entry with another route (pages.ts inlines API data).
 */
export async function edgeCached(
  c: Context<AppEnv>,
  policy: CachePolicy,
  compute: () => Promise<Response>,
  keyUrl: string | URL = c.req.url,
): Promise<Response> {
  const key = cacheKey(c.env, keyUrl)
  const hit = await cache().match(key)
  if (hit) {
    const age = (Date.now() - Number(hit.headers.get(STORED_AT) ?? 0)) / 1000
    if (age < policy.fresh) return withBrowserHeaders(hit, policy, 'HIT', age)
    if (age < policy.stale) {
      if (!inflight.has(key.url)) {
        const p = compute()
          .then((res) => (res.status === 200 ? store(key, res, policy) : undefined))
          .catch((err) => console.error('[cache] background refresh failed', key.url, err))
          .finally(() => inflight.delete(key.url))
        inflight.set(key.url, p)
        c.executionCtx.waitUntil(p)
      }
      return withBrowserHeaders(hit, policy, 'STALE', age)
    }
  }
  const res = await compute()
  if (res.status !== 200) return res
  c.executionCtx.waitUntil(store(key, res.clone(), policy))
  return withBrowserHeaders(res, policy, 'MISS', 0)
}

/** JSON through the same cache, for routes that inline API data into HTML. */
export async function edgeCachedJson<T>(
  c: Context<AppEnv>,
  policy: CachePolicy,
  keyUrl: string,
  compute: () => Promise<T | null>,
): Promise<T | null> {
  const res = await edgeCached(
    c,
    policy,
    async () => {
      const data = await compute()
      return data == null ? new Response('null', { status: 404 }) : Response.json(data)
    },
    keyUrl,
  )
  if (res.status !== 200) return null
  return (await res.json()) as T
}

/**
 * Drop entries in this data center — the one the moderator who just changed something is
 * using. Other colos pick the change up within the policy's `fresh` window.
 */
export async function purge(env: Pick<WorkerEnv, 'APP_URL'>, paths: string[]): Promise<void> {
  await Promise.all(paths.map((p) => cache().delete(cacheKey(env, new URL(p, env.APP_URL)))))
}

/** What changes when a preprint is published, versioned or withdrawn. */
export function catalogPathsFor(preprintId: string): string[] {
  return [
    `/api/v1/preprints/${preprintId}`,
    `/api/v1/preprints/${preprintId}/versions`,
    '/api/v1/preprints?per_page=6&sort=newest',
    '/api/v1/preprints?sort=newest',
    '/api/v1/preprints',
    '/api/v1/stats',
  ]
}

/**
 * Edge caching for catalog reads: stale-while-revalidate on top of the Workers Cache API.
 *
 * The Cache API keeps a copy per Cloudflare data center. A plain TTL means every visit after
 * the TTL lapses waits for D1 — on a quiet colo, that's most visits. Instead each stored copy
 * carries the time it was computed, and:
 *
 *  - younger than `fresh`: served as is;
 *  - younger than `untilChanged`, where the policy has it, and computed after the catalog
 *    last changed: served as is;
 *  - older than `fresh` but younger than `stale`: served immediately, and recomputed in the
 *    background (`waitUntil`), so the next visitor gets the new copy;
 *  - older than `stale`, or absent: computed now, then stored.
 *
 * So a reader almost never waits on the database, and a change in the catalog (an accepted
 * preprint, a withdrawal) reaches every colo within `fresh` seconds of the next visit there,
 * or for lists, about half a minute later (`catalogStamp`). The colo where a moderator acted is
 * purged immediately (`purge`), so they see their change. Requests in one isolate waiting on
 * the same key share one computation.
 *
 * Keys are the normalized URL (sorted parameters, the canonical host, only the parameters the
 * route reads), so `?a=1&b=2` and `?b=2&a=1` share one entry, and the workers.dev and custom
 * hostnames do too.
 *
 * Browsers get their own short `max-age` with `stale-while-revalidate`, written onto every
 * response, cache hit or not: the zone's Browser Cache TTL would otherwise stretch a cached
 * copy to hours.
 */
import type { Context } from 'hono'

import { parseSqlTime } from '~/shared/sql-time'

import { EXPORT_FORMATS } from './catalog/export'
import { readReplica } from './db'
import type { AppEnv, WorkerEnv } from './env'
import { USAGE_CURSOR } from './usage'

export interface CachePolicy {
  /** Seconds a copy is served without a background refresh. */
  fresh: number
  /** Seconds a copy may be served at all (refreshing in the background past `fresh`). */
  stale: number
  /** Browser `max-age`, seconds. */
  browser: number
  /**
   * Seconds a copy past `fresh` is still served as is, without a refresh, while nothing in the
   * catalog has changed since it was computed (`catalogStamp`). Without it a copy past `fresh`
   * is always refreshed on the next visit.
   */
  untilChanged?: number
}

export const POLICIES = {
  /**
   * Search results, listings, stats: change whenever a moderator accepts something, about twenty
   * times a day. A minute fresh, then up to fifteen while the catalog is unchanged: each data
   * center keeps its own copy, so a one-minute refresh cost every busy data center a recount of
   * each list it served, every minute.
   */
  list: { fresh: 60, stale: 86_400, browser: 30, untilChanged: 900 },
  /** One preprint, one author: change rarely. */
  record: { fresh: 300, stale: 86_400, browser: 60 },
  /** Taxonomy, licenses, dumps: change when an admin edits them. */
  reference: { fresh: 900, stale: 7 * 86_400, browser: 300 },
} satisfies Record<string, CachePolicy>

const STORED_AT = 'X-Edge-Stored-At'
/** When the stored copy's computation began: what it can have missed is what changed after. */
const COMPUTED_AT = 'X-Edge-Computed-At'

function cache(): Cache {
  return (caches as unknown as { default: Cache }).default
}

/** The data center's cache for responses that are not JSON (share images), where there is one. */
export function edgeCache(): Cache | null {
  return typeof caches === 'undefined' ? null : cache()
}

/**
 * The cache key for a URL: canonical host, sorted non-empty parameters.
 *
 * `params` names the parameters the route reads; any other is left out of the key, since it
 * cannot change the answer. Otherwise a link shared with `?utm_source=…` or `?fbclid=…` (a new
 * value per click), or a parameter made up to dodge the cache, would make every request a miss
 * and send it to D1. Without `params` every parameter is kept.
 */
export function cacheKey(
  env: Pick<WorkerEnv, 'APP_URL'>,
  url: string | URL,
  params?: readonly string[],
): Request {
  const u = new URL(url)
  const canonical = new URL(env.APP_URL)
  u.protocol = canonical.protocol
  u.host = canonical.host
  const entries = [...u.searchParams.entries()]
    .filter(([k, v]) => v !== '' && (!params || params.includes(k)))
    .sort(([a, x], [b, y]) => a.localeCompare(b) || x.localeCompare(y))
  u.search = new URLSearchParams(entries).toString()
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
  out.headers.delete(COMPUTED_AT)
  return out
}

/** A computed response, held so that every request waiting on it gets its own copy. */
interface Computed {
  status: number
  headers: [string, string][]
  body: ArrayBuffer
  startedAt: number
}

const response = (x: Computed) => new Response(x.body, { status: x.status, headers: x.headers })

/**
 * Computations in flight in this isolate, by cache key: a burst of requests for one key, missed
 * or stale, computes it once. Before, only background refreshes were shared, so a link posted
 * somewhere busy sent each of its first readers in a data center to D1 for the same answer.
 */
const computing = new Map<string, Promise<Computed>>()

function computeOnce(
  c: Context<AppEnv>,
  key: Request,
  policy: CachePolicy,
  compute: () => Promise<Response>,
): Promise<Computed> {
  const running = computing.get(key.url)
  // Another request's computation, which this one may not be allowed to see the end of: if the
  // request that started it has ended, the runtime fails every other request waiting on it
  // ("created by a request that has since ended"). Then compute here, unshared. Any other failure
  // stands for every waiter, so a struggling database isn't asked once per waiting request.
  if (running) {
    return running.catch((err: unknown) => {
      if (!endedRequest(err)) throw err
      return computeHere(c, key, policy, compute)
    })
  }
  const p = computeHere(c, key, policy, compute).finally(() => computing.delete(key.url))
  computing.set(key.url, p)
  return p
}

/** The runtime's refusal to settle a promise for a request other than the one that made it. */
export function endedRequest(err: unknown): boolean {
  return err instanceof Error && /request that has since ended|can never settle/i.test(err.message)
}

async function computeHere(
  c: Context<AppEnv>,
  key: Request,
  policy: CachePolicy,
  compute: () => Promise<Response>,
): Promise<Computed> {
  const startedAt = Date.now()
  const res = await compute()
  const x: Computed = {
    status: res.status,
    headers: [...res.headers],
    body: await res.arrayBuffer(),
    startedAt,
  }
  if (x.status === 200) c.executionCtx.waitUntil(store(key, x, policy))
  return x
}

async function store(key: Request, x: Computed, policy: CachePolicy): Promise<void> {
  const copy = response(x)
  copy.headers.set('Cache-Control', `public, max-age=${policy.stale}`)
  copy.headers.set(STORED_AT, String(Date.now()))
  copy.headers.set(COMPUTED_AT, String(x.startedAt))
  copy.headers.delete('Set-Cookie')
  await cache()
    .put(key, copy)
    .catch((err) => console.error('[cache] store failed', key.url, err))
}

/**
 * A copy is current if its computation began after the last change by more than this. The
 * margin covers a replica a few seconds behind the primary, the stamp's whole seconds, and a
 * stored count whose computation began a little before it was written.
 */
const CHANGE_MARGIN_MS = 30_000
/** How long an isolate trusts the stamp it read before reading it again. */
const STAMP_TTL_MS = 30_000

let stamp: { at: number | null; readAt: number } | null = null

/**
 * The newest `computed_at` in `catalog_aggregates`, leaving out the usage roll-up's cursor,
 * which moves every ten minutes and changes no list.
 */
export const CATALOG_STAMP_SQL = `SELECT max(computed_at) AS at FROM catalog_aggregates
  WHERE key != '${USAGE_CURSOR}'`

/**
 * When the catalog last changed or a stored count was last recomputed (the newest
 * `computed_at` in `catalog_aggregates`: the `changed` row that moderation, submissions, the
 * importer and DOI registration write, and each stored aggregate), in milliseconds. Read from
 * a replica at most every 30 seconds per isolate; null when it can't be read.
 */
async function catalogStamp(env: WorkerEnv): Promise<number | null> {
  if (stamp && Date.now() - stamp.readAt < STAMP_TTL_MS) return stamp.at
  let at: number | null = null
  try {
    const row = await readReplica(env).DB.prepare(CATALOG_STAMP_SQL).first<{ at: string | null }>()
    const t = row?.at ? parseSqlTime(row.at).getTime() : NaN
    at = Number.isFinite(t) ? t : null
  } catch (err) {
    // The last stamp read stands while D1 can't answer. Forgetting it made every list past
    // `fresh` count as changed, so each was recomputed just when the database was struggling.
    console.error('[cache] catalog stamp failed', err)
    at = stamp?.at ?? null
  }
  stamp = { at, readAt: Date.now() }
  return at
}

/** For tests: forget the stamp this isolate read, and which refreshes failed. */
export function resetCatalogStamp(): void {
  stamp = null
  failedAt.clear()
}

/** How long a key whose background refresh failed is served stale before another is tried. */
const REFRESH_BACKOFF_MS = 30_000

/**
 * When each key's background refresh last failed, in this isolate. Without the wait, every
 * request for a stale key started another computation the moment the last one failed: the
 * more D1 struggled, the more it was asked.
 */
const failedAt = new Map<string, number>()

function refreshFailedLately(url: string): boolean {
  const at = failedAt.get(url)
  if (at == null) return false
  if (Date.now() - at < REFRESH_BACKOFF_MS) return true
  failedAt.delete(url)
  return false
}

function noteRefreshFailed(url: string): void {
  if (failedAt.size > 5_000) failedAt.clear()
  failedAt.set(url, Date.now())
}

/** Whether a copy past `fresh` may be served as is, because nothing changed after it. */
async function unchangedSince(c: Context<AppEnv>, policy: CachePolicy, hit: Response, age: number) {
  if (!policy.untilChanged || age >= policy.untilChanged) return false
  const computedAt = Number(hit.headers.get(COMPUTED_AT))
  if (!computedAt) return false
  const changedAt = await catalogStamp(c.env)
  return changedAt != null && computedAt - CHANGE_MARGIN_MS > changedAt
}

/**
 * Serve `compute()` through the edge cache. Only 200s are stored. `keyUrl` defaults to the
 * request URL; pass one to share an entry with another route (pages.ts inlines API data).
 * `params`: the query parameters the route reads (`cacheKey`).
 */
export async function edgeCached(
  c: Context<AppEnv>,
  policy: CachePolicy,
  compute: () => Promise<Response>,
  keyUrl: string | URL = c.req.url,
  params?: readonly string[],
): Promise<Response> {
  const key = cacheKey(c.env, keyUrl, params)
  const hit = await cache().match(key)
  if (hit) {
    const age = (Date.now() - Number(hit.headers.get(STORED_AT) ?? 0)) / 1000
    if (age < policy.fresh) return withBrowserHeaders(hit, policy, 'HIT', age)
    if (age < policy.stale) {
      if (await unchangedSince(c, policy, hit, age)) {
        return withBrowserHeaders(hit, policy, 'HIT', age)
      }
      if (!computing.has(key.url) && !refreshFailedLately(key.url)) {
        const p = computeOnce(c, key, policy, compute).then(
          (x) => {
            if (x.status >= 500) noteRefreshFailed(key.url)
          },
          (err) => {
            noteRefreshFailed(key.url)
            console.error('[cache] background refresh failed', key.url, err)
          },
        )
        c.executionCtx.waitUntil(p)
      }
      return withBrowserHeaders(hit, policy, 'STALE', age)
    }
  }
  const x = await computeOnce(c, key, policy, compute)
  if (x.status !== 200) return response(x)
  return withBrowserHeaders(response(x), policy, 'MISS', 0)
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

/** The `format` values a record is cached under, besides none (routes/v1.ts, `RECORD_PARAMS`). */
const RECORD_FORMATS = ['json', ...EXPORT_FORMATS]

/**
 * One preprint's own records: the record, its version list and, with `versions`, each version's
 * record, each also as it is cached per export format (a citation file carries the title,
 * authors and abstract too, and would otherwise outlive a withdrawal or takedown).
 */
export function recordPathsFor(preprintId: string, versions = 0): string[] {
  const records = [
    `/api/v1/preprints/${preprintId}`,
    ...Array.from(
      { length: versions },
      (_, i) => `/api/v1/preprints/${preprintId}/versions/${i + 1}`,
    ),
  ]
  return [
    ...records,
    `/api/v1/preprints/${preprintId}/versions`,
    ...records.flatMap((path) => RECORD_FORMATS.map((format) => `${path}?format=${format}`)),
  ]
}

/**
 * What changes when a preprint is published, versioned or withdrawn. With `versions`, the number
 * of its latest version, each version's own record too (`/versions/<n>`), which a withdrawal,
 * restore or removal of files changes.
 */
export function catalogPathsFor(preprintId: string, versions = 0): string[] {
  return [
    ...recordPathsFor(preprintId, versions),
    '/api/v1/preprints?per_page=6&sort=newest',
    '/api/v1/preprints?sort=newest',
    '/api/v1/preprints',
    '/api/v1/stats',
  ]
}

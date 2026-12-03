import type { Context } from 'hono'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { cacheKey, catalogPathsFor, edgeCached, resetCatalogStamp } from './cache'
import type { AppEnv } from './env'

/** An in-memory stand-in for the Workers Cache API. */
class MemoryCache {
  store = new Map<string, Response>()
  async match(req: Request) {
    return this.store.get(req.url)?.clone()
  }
  async put(req: Request, res: Response) {
    this.store.set(req.url, res)
  }
  async delete(req: Request) {
    return this.store.delete(req.url)
  }
}

const env = { APP_URL: 'https://next.psyarxiv.org' }
const policy = { fresh: 60, stale: 3600, browser: 30 }

function ctx(url: string) {
  const pending: Promise<unknown>[] = []
  const c = {
    env,
    req: { url },
    executionCtx: { waitUntil: (p: Promise<unknown>) => pending.push(p) },
  } as unknown as Context<AppEnv>
  return { c, settle: () => Promise.all(pending) }
}

let mem: MemoryCache
beforeEach(() => {
  resetCatalogStamp()
  mem = new MemoryCache()
  vi.stubGlobal('caches', { default: mem })
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-10-17T12:00:00Z'))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('cacheKey', () => {
  it('sorts parameters, drops empty ones and uses the canonical host', () => {
    const a = cacheKey(env, 'https://x.workers.dev/api/v1/preprints?q=a&page=2&license=')
    const b = cacheKey(env, 'https://next.psyarxiv.org/api/v1/preprints?page=2&q=a')
    expect(a.url).toBe(b.url)
    expect(a.url).toBe('https://next.psyarxiv.org/api/v1/preprints?page=2&q=a')
  })

  it('keeps only the parameters the route reads', () => {
    const shared = 'https://next.psyarxiv.org/api/v1/preprints?q=a&utm_source=x&fbclid=123&page=2'
    expect(cacheKey(env, shared, ['q', 'page']).url).toBe(
      'https://next.psyarxiv.org/api/v1/preprints?page=2&q=a',
    )
    expect(cacheKey(env, 'https://next.psyarxiv.org/api/v1/stats?x=1', []).url).toBe(
      'https://next.psyarxiv.org/api/v1/stats',
    )
    // A repeated parameter keeps every value.
    expect(cacheKey(env, `${shared}&subject=b&subject=a`, ['subject']).url).toBe(
      'https://next.psyarxiv.org/api/v1/preprints?subject=a&subject=b',
    )
  })
})

describe('edgeCached', () => {
  const url = 'https://next.psyarxiv.org/api/v1/stats'

  it('computes on a miss, then serves the stored copy while fresh', async () => {
    const compute = vi.fn(async () => Response.json({ n: 1 }))
    const first = ctx(url)
    const r1 = await edgeCached(first.c, policy, compute)
    await first.settle()
    expect(r1.headers.get('X-Cache')).toBe('MISS')
    expect(r1.headers.get('Cache-Control')).toBe('public, max-age=30, stale-while-revalidate=240')

    vi.advanceTimersByTime(30_000)
    const r2 = await edgeCached(ctx(url).c, policy, compute)
    expect(r2.headers.get('X-Cache')).toBe('HIT')
    expect(await r2.json()).toEqual({ n: 1 })
    expect(compute).toHaveBeenCalledTimes(1)
  })

  it('serves a stale copy at once and refreshes it in the background', async () => {
    let n = 0
    const compute = vi.fn(async () => Response.json({ n: ++n }))
    const first = ctx(url)
    await edgeCached(first.c, policy, compute)
    await first.settle()

    vi.advanceTimersByTime(120_000)
    const second = ctx(url)
    const stale = await edgeCached(second.c, policy, compute)
    expect(stale.headers.get('X-Cache')).toBe('STALE')
    expect(await stale.json()).toEqual({ n: 1 })
    await second.settle()

    const fresh = await edgeCached(ctx(url).c, policy, compute)
    expect(fresh.headers.get('X-Cache')).toBe('HIT')
    expect(await fresh.json()).toEqual({ n: 2 })
  })

  it('recomputes once the copy is past the stale window, and never stores errors', async () => {
    const first = ctx(url)
    await edgeCached(first.c, policy, async () => Response.json({ n: 1 }))
    await first.settle()
    vi.advanceTimersByTime(3_700_000)
    const r = await edgeCached(ctx(url).c, policy, async () => new Response('no', { status: 500 }))
    expect(r.status).toBe(500)
    expect(mem.store.size).toBe(1)
  })

  it('shares one computation among requests for the same key', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    const compute = vi.fn(async () => {
      await gate
      return Response.json({ n: 1 })
    })
    const a = ctx(url)
    const b = ctx(url)
    const pa = edgeCached(a.c, policy, compute)
    const pb = edgeCached(b.c, policy, compute)
    release()
    const [ra, rb] = await Promise.all([pa, pb])
    await a.settle()
    expect(compute).toHaveBeenCalledTimes(1)
    expect(await ra.json()).toEqual({ n: 1 })
    expect(await rb.json()).toEqual({ n: 1 })
    expect(ra.headers.get('X-Cache')).toBe('MISS')
    expect(mem.store.size).toBe(1)
  })

  it('passes an error to every request waiting on it', async () => {
    const compute = vi.fn(async () => {
      throw new Error('D1 overloaded')
    })
    const results = await Promise.allSettled([
      edgeCached(ctx(url).c, policy, compute),
      edgeCached(ctx(url).c, policy, compute),
    ])
    expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected'])
    expect(compute).toHaveBeenCalledTimes(1)
    // Nothing left in flight: the next request computes again.
    await edgeCached(ctx(url).c, policy, async () => Response.json({ n: 2 }))
    expect(compute).toHaveBeenCalledTimes(1)
  })

  it('computes its own answer when the request that started the shared one has ended', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    // What the runtime gives a request awaiting a promise made by one that has ended.
    const ended = new Error(
      'This promise was created by a request that has since ended, so it can never settle.',
    )
    const first = vi.fn(async () => {
      await gate
      throw ended
    })
    const own = vi.fn(async () => Response.json({ n: 2 }))
    const pa = edgeCached(ctx(url).c, policy, first)
    const pb = edgeCached(ctx(url).c, policy, own)
    release()
    const [ra, rb] = await Promise.allSettled([pa, pb])
    expect(ra.status).toBe('rejected')
    expect(rb.status).toBe('fulfilled')
    expect(await (rb as PromiseFulfilledResult<Response>).value.json()).toEqual({ n: 2 })
    expect(first).toHaveBeenCalledTimes(1)
    expect(own).toHaveBeenCalledTimes(1)
  })
})

describe('edgeCached while the database fails', () => {
  const url = 'https://next.psyarxiv.org/api/v1/preprints?q=down'

  it('serves the stale copy and waits before trying the refresh again', async () => {
    let fail = false
    const compute = vi.fn(async () => {
      if (fail) throw new Error('D1 DB is overloaded')
      return Response.json({ ok: true })
    })
    const first = ctx(url)
    await edgeCached(first.c, policy, compute)
    await first.settle()
    vi.spyOn(console, 'error').mockImplementation(() => {})

    fail = true
    vi.advanceTimersByTime(120_000)
    const second = ctx(url)
    expect((await edgeCached(second.c, policy, compute)).headers.get('X-Cache')).toBe('STALE')
    await second.settle()
    expect(compute).toHaveBeenCalledTimes(2)

    // The requests of the next half minute are answered stale without asking the database.
    for (let i = 0; i < 5; i++) {
      const again = ctx(url)
      expect((await edgeCached(again.c, policy, compute)).headers.get('X-Cache')).toBe('STALE')
      await again.settle()
    }
    expect(compute).toHaveBeenCalledTimes(2)

    fail = false
    vi.advanceTimersByTime(31_000)
    const later = ctx(url)
    await edgeCached(later.c, policy, compute)
    await later.settle()
    expect(compute).toHaveBeenCalledTimes(3)
    vi.restoreAllMocks()
  })
})

describe('edgeCached until the catalog changes', () => {
  const url = 'https://next.psyarxiv.org/api/v1/preprints?subject=x'
  const list = { fresh: 60, stale: 86_400, browser: 30, untilChanged: 900 }

  /** A database whose `catalog_aggregates` says the catalog last changed at `changed`. */
  function withStamp(changed: () => string | null) {
    const reads = { n: 0 }
    const DB = {
      prepare: () => ({
        first: async () => {
          reads.n++
          return { at: changed() }
        },
      }),
    }
    const make = () => {
      const pending: Promise<unknown>[] = []
      const c = {
        env: { ...env, DB },
        req: { url },
        executionCtx: { waitUntil: (p: Promise<unknown>) => pending.push(p) },
      } as unknown as Context<AppEnv>
      return { c, settle: () => Promise.all(pending) }
    }
    return { make, reads }
  }

  it('serves a copy past fresh as is while nothing changed after it', async () => {
    // The last change an hour before the copy.
    const { make, reads } = withStamp(() => '2026-10-17 11:00:00')
    let n = 0
    const compute = vi.fn(async () => Response.json({ n: ++n }))
    const first = make()
    await edgeCached(first.c, list, compute)
    await first.settle()

    vi.advanceTimersByTime(300_000)
    const r = await edgeCached(make().c, list, compute)
    expect(r.headers.get('X-Cache')).toBe('HIT')
    expect(await r.json()).toEqual({ n: 1 })
    expect(compute).toHaveBeenCalledTimes(1)

    // The stamp is read once per 30 seconds, not per request.
    await edgeCached(make().c, list, compute)
    expect(reads.n).toBe(1)
  })

  it('refreshes a copy computed before a change', async () => {
    let changed = '2026-10-17 11:00:00'
    const { make } = withStamp(() => changed)
    let n = 0
    const compute = vi.fn(async () => Response.json({ n: ++n }))
    const first = make()
    await edgeCached(first.c, list, compute)
    await first.settle()

    vi.advanceTimersByTime(120_000)
    changed = '2026-10-17 12:01:30'
    const second = make()
    const r = await edgeCached(second.c, list, compute)
    expect(r.headers.get('X-Cache')).toBe('STALE')
    await second.settle()
    expect(compute).toHaveBeenCalledTimes(2)
  })

  it('refreshes a copy computed within the margin after a change', async () => {
    // A change ten seconds before: a replica behind the primary may not have had it.
    const { make } = withStamp(() => '2026-10-17 11:59:50')
    const compute = vi.fn(async () => Response.json({ n: 1 }))
    const first = make()
    await edgeCached(first.c, list, compute)
    await first.settle()
    vi.advanceTimersByTime(120_000)
    const r = await edgeCached(make().c, list, compute)
    expect(r.headers.get('X-Cache')).toBe('STALE')
  })

  it('refreshes past untilChanged, or when the stamp cannot be read', async () => {
    const { make } = withStamp(() => '2026-10-17 11:00:00')
    const compute = vi.fn(async () => Response.json({ n: 1 }))
    const first = make()
    await edgeCached(first.c, list, compute)
    await first.settle()
    vi.advanceTimersByTime(901_000)
    expect((await edgeCached(make().c, list, compute)).headers.get('X-Cache')).toBe('STALE')

    resetCatalogStamp()
    const broken = make()
    ;(broken.c.env as unknown as { DB: unknown }).DB = {
      prepare: () => ({
        first: async () => {
          throw new Error('overloaded')
        },
      }),
    }
    mem.store.clear()
    const again = make()
    await edgeCached(again.c, list, compute)
    await again.settle()
    vi.advanceTimersByTime(120_000)
    expect((await edgeCached(broken.c, list, compute)).headers.get('X-Cache')).toBe('STALE')
  })
})

describe('catalogPathsFor', () => {
  it('names a record and each version as cached per export format, and the lists', () => {
    const paths = catalogPathsFor('abc23', 2)
    for (const path of [
      '/api/v1/preprints/abc23',
      '/api/v1/preprints/abc23?format=ris',
      '/api/v1/preprints/abc23?format=bibtex',
      '/api/v1/preprints/abc23/versions',
      '/api/v1/preprints/abc23/versions/2',
      '/api/v1/preprints/abc23/versions/2?format=csv',
      '/api/v1/preprints',
      '/api/v1/stats',
    ]) {
      expect(paths).toContain(path)
    }
    // Each is the key a request for it is stored under.
    expect(
      cacheKey(env, 'https://next.psyarxiv.org/api/v1/preprints/abc23?format=ris', ['format']).url,
    ).toBe(cacheKey(env, new URL('/api/v1/preprints/abc23?format=ris', env.APP_URL)).url)
  })
})

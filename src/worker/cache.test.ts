import type { Context } from 'hono'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { cacheKey, edgeCached } from './cache'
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
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { PreprintRecord } from '../catalog/search'

const getPreprint = vi.fn()
vi.mock('../catalog/search', async (orig) => ({
  ...(await orig<typeof import('../catalog/search')>()),
  getPreprint: (...args: unknown[]) => getPreprint(...args),
}))
vi.mock('../db', () => ({ readReplica: (env: unknown) => env }))

const { pages } = await import('./pages')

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

const env = {
  APP_URL: 'https://next.psyarxiv.org',
  ASSETS: { fetch: async () => new Response('<html><head></head><body></body></html>') },
}
const executionCtx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} }

function get(path: string) {
  return pages.request(path, { method: 'GET' }, env, executionCtx as never)
}

beforeEach(() => {
  vi.stubGlobal('caches', { default: new MemoryCache() })
  getPreprint.mockReset()
})
afterEach(() => vi.unstubAllGlobals())

describe('preprint redirects', () => {
  it('sends the work to its latest version, temporarily', async () => {
    getPreprint.mockResolvedValue({
      id: '7hcjw',
      version: 3,
      state: 'published',
      versions: [],
    } as unknown as PreprintRecord)
    const res = await get('/preprint/7hcjw?utm_source=x')
    expect(res.status).toBe(302)
    expect(res.headers.get('Location')).toBe('/preprint/7hcjw/v3?utm_source=x')
  })

  it("sends OSF's <id>_v<n> to the clean path, permanently", async () => {
    for (const path of ['/preprint/7hcjw_v2', '/preprints/psyarxiv/7hcjw_v2']) {
      const res = await get(path)
      expect(res.status).toBe(301)
      expect(res.headers.get('Location')).toBe('/preprint/7hcjw/v2')
    }
    const bare = await get('/preprints/psyarxiv/7hcjw/download')
    expect(bare.status).toBe(301)
    expect(bare.headers.get('Location')).toBe('/preprint/7hcjw')
    expect(getPreprint).not.toHaveBeenCalled()
  })

  it('normalises the version segment', async () => {
    const res = await get('/preprint/7hcjw/2')
    expect(res.status).toBe(301)
    expect(res.headers.get('Location')).toBe('/preprint/7hcjw/v2')
  })
})

// @vitest-environment node
import { memoryStorage } from '@knowledgefutures/sdk/storage/testing'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { TEST_OG_FONTS } from '~/test/og-fonts'

import type { PreprintRecord } from '../catalog/search'
import { cardHash, preprintCard } from '../og/card'
import { setStorageForTests } from '../storage'

const getPreprint = vi.fn()
vi.mock('../catalog/search', async (orig) => ({
  ...(await orig<typeof import('../catalog/search')>()),
  getPreprint: (...args: unknown[]) => getPreprint(...args),
}))
vi.mock('../db', () => ({ readReplica: (env: unknown) => env }))
// The Worker's fonts come through wrangler's bundling; here, from node_modules.
vi.mock('../og/fonts', () => ({ OG_FONTS: TEST_OG_FONTS }))
const renderCard = vi.fn()
vi.mock('../og/render', async (orig) => {
  const real = await orig<typeof import('../og/render')>()
  renderCard.mockImplementation(real.renderCard)
  return { ...real, renderCard: (...a: Parameters<typeof real.renderCard>) => renderCard(...a) }
})

const { og } = await import('./og')

class MemoryCache {
  store = new Map<string, Response>()
  async match(req: Request) {
    return this.store.get(req.url)?.clone()
  }
  async put(req: Request, res: Response) {
    this.store.set(req.url, res)
  }
}

const v3 = { version: 3, title: '', postedAt: '2026-04-24 16:49:18', state: 'published' }
const rec = {
  id: 'bupz6',
  title: 'Sleep Links Gist Abstraction to Veridical Memory',
  version: 3,
  state: 'published',
  firstPostedAt: '2025-04-04 09:01:42',
  purgedAt: null,
  authorCount: 1,
  authors: [{ name: 'Gordon Feld' }],
  versions: [v3],
} as unknown as PreprintRecord
const hash = cardHash(preprintCard(rec, rec, v3 as never)!)

const env = { APP_URL: 'https://next.psyarxiv.org', DB: {} }
let pending: Promise<unknown>[] = []
const executionCtx = {
  waitUntil: (p: Promise<unknown>) => pending.push(p),
  passThroughOnException: () => {},
  props: {},
}
let store: ReturnType<typeof memoryStorage>
async function get(path: string) {
  const res = await og.request(path, { method: 'GET' }, env, executionCtx as never)
  await Promise.all(pending)
  pending = []
  return res
}

beforeEach(() => {
  vi.stubGlobal('caches', { default: new MemoryCache() })
  store = memoryStorage()
  setStorageForTests(store)
  getPreprint.mockReset()
  getPreprint.mockResolvedValue(rec)
  renderCard.mockClear()
})
afterEach(() => {
  vi.unstubAllGlobals()
  setStorageForTests(undefined)
})

describe('share images', () => {
  it('draws a version once, then serves it from the cache, a year with the right hash', async () => {
    const res = await get(`/og/bupz6/v3.png?h=${hash}`)
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('image/png')
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable')
    expect((await res.arrayBuffer()).byteLength).toBeGreaterThan(1000)
    expect(await store.get(`og/bupz6_v3-${hash}.png`)).toBeTruthy()

    await get(`/og/bupz6/v3.png?h=${hash}`)
    expect(renderCard).toHaveBeenCalledTimes(1)
  })

  it('serves from storage when the edge has no copy (another data center)', async () => {
    await get(`/og/bupz6/v3.png?h=${hash}`)
    vi.stubGlobal('caches', { default: new MemoryCache() })
    expect((await get(`/og/bupz6/v3.png?h=${hash}`)).status).toBe(200)
    expect(renderCard).toHaveBeenCalledTimes(1)
  })

  it('gives an old or missing hash the current image, briefly', async () => {
    const res = await get('/og/bupz6/v3.png?h=old')
    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=3600')
  })

  it('answers 404 for no such preprint, version or file name', async () => {
    getPreprint.mockResolvedValueOnce(null)
    expect((await get('/og/nope1/v1.png')).status).toBe(404)
    expect((await get('/og/bupz6/v9.png')).status).toBe(404)
    expect((await get('/og/bupz6/v3.jpg')).status).toBe(404)
  })

  it('stands the site image in for titles the fonts lack', async () => {
    getPreprint.mockResolvedValue({ ...rec, title: '神経心理学誌における統計解析方法の実態' })
    const res = await get('/og/bupz6/v3.png')
    expect(res.status).toBe(200)
    expect(renderCard.mock.calls[0]?.[0]).toEqual({ kind: 'site' })
    expect(await store.list({ prefix: 'og/' })).toMatchObject({ objects: [] })
  })
})

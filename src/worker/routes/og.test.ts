// @vitest-environment node
import { memoryStorage } from '@knowledgefutures/sdk/storage/testing'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { TEST_OG_FONTS } from '~/test/og-fonts'

import type { PreprintRecord } from '../catalog/search'
import { cardHash, preprintCard, SITE_IMAGE_PATH } from '../og/card'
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

const v1 = { version: 1, title: '', postedAt: '2025-04-04 09:01:42', state: 'published' }
const v2 = { ...v1, version: 2, title: 'An older title', postedAt: '2025-04-15 16:12:08' }
const v3 = { ...v1, version: 3, postedAt: '2026-04-24 16:49:18' }
const rec = {
  id: 'bupz6',
  title: 'Sleep Links Gist Abstraction to Veridical Memory',
  version: 3,
  state: 'published',
  firstPostedAt: '2025-04-04 09:01:42',
  purgedAt: null,
  authorCount: 1,
  authors: [{ name: 'Gordon Feld' }],
  versions: [v1, v2, v3],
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
  it('draws a card once, then serves it from the cache for a year', async () => {
    const res = await get(`/og/bupz6/${hash}.png`)
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('image/png')
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable')
    expect((await res.arrayBuffer()).byteLength).toBeGreaterThan(1000)
    expect(await store.get(`og/bupz6-${hash}.png`)).toBeTruthy()

    await get(`/og/bupz6/${hash}.png`)
    expect(renderCard).toHaveBeenCalledTimes(1)
  })

  it('shares one image among versions that look alike, and draws the one that differs', async () => {
    const older = cardHash(preprintCard(rec, rec, v2 as never)!)
    expect(cardHash(preprintCard(rec, rec, v1 as never)!)).toBe(hash)
    expect(older).not.toBe(hash)
    expect((await get(`/og/bupz6/${older}.png`)).status).toBe(200)
    expect(renderCard.mock.calls[0]?.[0]).toMatchObject({ title: 'An older title' })
  })

  it('serves from storage when the edge has no copy (another data center)', async () => {
    await get(`/og/bupz6/${hash}.png`)
    vi.stubGlobal('caches', { default: new MemoryCache() })
    expect((await get(`/og/bupz6/${hash}.png`)).status).toBe(200)
    expect(renderCard).toHaveBeenCalledTimes(1)
  })

  it('sends an address no version has any more to the latest image', async () => {
    const res = await get('/og/bupz6/0ld.png')
    expect(res.status).toBe(302)
    expect(res.headers.get('Location')).toBe(`/og/bupz6/${hash}.png`)
    expect(renderCard).not.toHaveBeenCalled()
  })

  it('sends a card that fails to draw to the site image, and keeps nothing', async () => {
    renderCard.mockRejectedValueOnce(new Error('boom'))
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await get(`/og/bupz6/${hash}.png`)
    expect(res.status).toBe(302)
    expect(res.headers.get('Location')).toBe(SITE_IMAGE_PATH)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(await store.get(`og/bupz6-${hash}.png`)).toBeNull()
    err.mockRestore()
  })

  it('answers 404 for no such preprint or file name', async () => {
    getPreprint.mockResolvedValueOnce(null)
    expect((await get(`/og/nope1/${hash}.png`)).status).toBe(404)
    expect((await get(`/og/bupz6/${hash}.jpg`)).status).toBe(404)
  })

  it('sends a preprint whose title the fonts lack to the site image', async () => {
    getPreprint.mockResolvedValue({
      ...rec,
      title: '神経心理学誌における統計解析方法の実態',
      versions: [v1],
    })
    const res = await get('/og/bupz6/0ld.png')
    expect(res.status).toBe(302)
    expect(res.headers.get('Location')).toBe(SITE_IMAGE_PATH)
  })

  it('draws the site image', async () => {
    const res = await get('/og/site.png')
    expect(res.status).toBe(200)
    expect(renderCard.mock.calls[0]?.[0]).toMatchObject({ kind: 'site' })
    expect(await store.list({ prefix: 'og/' })).toMatchObject({ objects: [] })
  })
})

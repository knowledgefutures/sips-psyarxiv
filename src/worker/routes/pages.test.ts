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

/** Workers' HTMLRewriter, as a pass-through: these tests read statuses, not markup. */
class PassThroughRewriter {
  on() {
    return this
  }
  transform(res: Response) {
    return res
  }
}

beforeEach(() => {
  vi.stubGlobal('caches', { default: new MemoryCache() })
  vi.stubGlobal('HTMLRewriter', PassThroughRewriter)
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
    expect(getPreprint).not.toHaveBeenCalled()
  })

  it("sends OSF's short links at the root to the work or the version, temporarily", async () => {
    for (const [from, to] of [
      ['/7hcjw', '/preprint/7hcjw'],
      ['/7hcjw/', '/preprint/7hcjw'],
      ['/7HCJW', '/preprint/7hcjw'],
      ['/7hcjw_v2', '/preprint/7hcjw/v2'],
      ['/7hcjw_v2/?utm_source=x', '/preprint/7hcjw/v2?utm_source=x'],
    ]) {
      const res = await get(from!)
      expect(res.status, from).toBe(302)
      expect(res.headers.get('Location'), from).toBe(to)
    }
    expect(getPreprint).not.toHaveBeenCalled()
  })

  it('sends /<id>/v<n> at the root to the version, temporarily', async () => {
    for (const [from, to] of [
      ['/wu6sn/v1', '/preprint/wu6sn/v1'],
      ['/wu6sn/v1/', '/preprint/wu6sn/v1'],
      ['/WU6SN/V2', '/preprint/wu6sn/v2'],
      ['/wu6sn/v1.2', '/preprint/wu6sn/v1.2'],
      ['/wu6sn/v1?utm_source=x', '/preprint/wu6sn/v1?utm_source=x'],
    ]) {
      const res = await get(from!)
      expect(res.status, from).toBe(302)
      expect(res.headers.get('Location'), from).toBe(to)
    }
    for (const path of ['/staff/v1', '/wu6sn_v1/v1', '/wu6sn/1', '/wu6sn/v0', '/abcdef/v1']) {
      expect((await get(path)).headers.get('Location'), path).toBeNull()
    }
    expect(getPreprint).not.toHaveBeenCalled()
  })

  it("leaves the site's own names at the root to the app", async () => {
    for (const path of ['/about', '/stats', '/terms', '/staff', '/login', '/search', '/abcdef']) {
      const res = await get(path)
      expect(res.headers.get('Location'), path).toBeNull()
    }
  })

  describe("OSF's download links", () => {
    const rec = (over: Partial<PreprintRecord> = {}) =>
      ({
        id: '7hcjw',
        version: 2,
        filesAvailable: true,
        versions: [
          { version: 1, fileUrl: '/files/osf/7hcjw_v1/1/a.pdf' },
          { version: 2, fileUrl: '/preprint/7hcjw/v2.pdf' },
        ],
        ...over,
      }) as unknown as PreprintRecord

    it('sends the work, or a version, to its file', async () => {
      getPreprint.mockResolvedValue(rec())
      for (const [from, to] of [
        ['/7hcjw/download', '/preprint/7hcjw/v2.pdf'],
        ['/7hcjw/download/', '/preprint/7hcjw/v2.pdf'],
        ['/7HCJW/download', '/preprint/7hcjw/v2.pdf'],
        ['/7hcjw_v1/download', '/files/osf/7hcjw_v1/1/a.pdf'],
        ['/preprints/psyarxiv/7hcjw/download', '/preprint/7hcjw/v2.pdf'],
        ['/preprints/psyarxiv/7hcjw_v1/download/', '/files/osf/7hcjw_v1/1/a.pdf'],
      ]) {
        const res = await get(from!)
        expect(res.status, from).toBe(302)
        expect(res.headers.get('Location'), from).toBe(to)
      }
    })

    it("sends to the page when there is no copy here, the files are gone, or there's no such version", async () => {
      getPreprint.mockResolvedValue(
        rec({
          versions: [
            { version: 1, fileUrl: 'https://osf.io/download/46s3c/' },
            { version: 2, fileUrl: null },
          ],
        } as never),
      )
      expect((await get('/7hcjw_v1/download')).headers.get('Location')).toBe('/preprint/7hcjw/v1')
      expect((await get('/7hcjw/download')).headers.get('Location')).toBe('/preprint/7hcjw/v2')
      expect((await get('/7hcjw_v9/download')).headers.get('Location')).toBe('/preprint/7hcjw')
      getPreprint.mockResolvedValue(rec({ filesAvailable: false }))
      expect((await get('/7hcjw/download')).headers.get('Location')).toBe('/preprint/7hcjw/v2')
    })

    it('is a 404 for a preprint that does not exist, or a path that is not an OSF id', async () => {
      getPreprint.mockResolvedValue(null)
      expect((await get('/zzzzz/download')).status).toBe(404)
      getPreprint.mockReset()
      expect((await get('/about-us/download')).status).toBe(404)
      expect(getPreprint).not.toHaveBeenCalled()
    })
  })

  it("sends OSF's front page, search and submit form for PsyArXiv to ours", async () => {
    for (const [from, to] of [
      ['/preprints/psyarxiv', '/'],
      ['/preprints/psyarxiv/', '/'],
      ['/preprints/psyarxiv/discover?q=memory', '/search?q=memory'],
      ['/discover?q=memory', '/search?q=memory'],
      ['/preprints/psyarxiv/submit', '/submit'],
    ]) {
      const res = await get(from!)
      expect(res.status).toBe(301)
      expect(res.headers.get('Location')).toBe(to)
    }
  })

  it('sends the old blog to News and the About pages', async () => {
    for (const [from, to] of [
      ['/blog', '/news'],
      ['/blog/', '/news'],
      ['/blog/2026/11/02/psyarxiv-migration-faqs/', '/news/psyarxiv-migration-faqs'],
      ['/blog/2016/09/19/psyarxiv-faq', '/news/psyarxiv-faq'],
      ['/blog/2020/10/29/manymodels/?utm_source=x', '/news/manymodels?utm_source=x'],
      ['/blog/psyarxiv-migration-faqs', '/news/psyarxiv-migration-faqs'],
      ['/blog/faq-frequently-asked-questions/', '/about/faq'],
      ['/blog/about-psyarxiv/', '/about'],
      ['/blog/psyarxiv-member-institutions/', '/about#members'],
      ['/blog/tag/preprints/', '/news'],
      ['/blog/category/uncategorized/', '/news'],
      ['/blog/2026/11/', '/news'],
      ['/blog/page/2/', '/news'],
      ['/blog/feed/', '/news'],
      ['/blog/wp-content/uploads/2020/09/logo.png', '/news'],
    ]) {
      const res = await get(from!)
      expect(res.status, from).toBe(301)
      expect(res.headers.get('Location'), from).toBe(to)
    }
  })

  it('normalizes the version segment', async () => {
    const res = await get('/preprint/7hcjw/2')
    expect(res.status).toBe(301)
    expect(res.headers.get('Location')).toBe('/preprint/7hcjw/v2')
  })
})

describe('short addresses', () => {
  it('sends /policies, /faq, and /faqs to their pages, permanently', async () => {
    for (const [from, to] of [
      ['/policies', '/about/policies'],
      ['/faq', '/about/faq'],
      ['/faqs', '/about/faq'],
    ] as const) {
      const res = await get(from)
      expect(res.status).toBe(301)
      expect(res.headers.get('Location')).toBe(to)
    }
  })
})

describe('not found', () => {
  const rec = {
    id: '7hcjw',
    version: 2,
    state: 'published',
    title: 'T',
    authors: [],
    tags: [],
    versions: [
      { version: 2, title: 'T', state: 'published' },
      { version: 1, title: 'T', state: 'published' },
    ],
  } as unknown as PreprintRecord

  it('is a 404 for a preprint that does not exist', async () => {
    getPreprint.mockResolvedValue(null)
    expect((await get('/preprint/nopes')).status).toBe(404)
    expect((await get('/preprint/nopes/v1')).status).toBe(404)
  })

  it('is a 404 for a version that does not exist, or a path that is not a page', async () => {
    getPreprint.mockResolvedValue(rec)
    expect((await get('/preprint/7hcjw/v9')).status).toBe(404)
    expect((await get('/preprint/7hcjw/latest')).status).toBe(404)
    expect((await get('/preprint/7hcjw/v1/extra')).status).toBe(404)
    expect((await get('/preprint/7hcjw/v1')).status).toBe(200)
  })

  it('serves the app with a 503 when the catalog fails: not a 404, and not a page to index', async () => {
    getPreprint.mockRejectedValue(new Error('D1 is down'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    for (const path of ['/preprint/7hcjw', '/preprint/7hcjw/v1']) {
      const res = await get(path)
      expect(res.status).toBe(503)
      expect(await res.text()).toContain('<body>')
    }
  })
})

describe('sub-versions', () => {
  const sub = (n: number) => ({ label: `1.${n}`, revision: n, postedAt: null, fileUrl: null })
  const rec = {
    id: 'tekq2',
    version: 2,
    state: 'published',
    title: 'T',
    authors: [],
    tags: [],
    versions: [
      { version: 2, title: 'T', state: 'published', subVersions: [] },
      { version: 1, title: 'T', state: 'published', subVersions: [sub(1), sub(2), sub(3)] },
    ],
  } as unknown as PreprintRecord

  beforeEach(() => getPreprint.mockResolvedValue(rec))

  it('serves an earlier file at its own address', async () => {
    expect((await get('/preprint/tekq2/v1.1')).status).toBe(200)
    expect((await get('/preprint/tekq2/v1.2')).status).toBe(200)
  })

  it('sends the last file to the version itself', async () => {
    const res = await get('/preprint/tekq2/v1.3')
    expect(res.status).toBe(301)
    expect(res.headers.get('Location')).toBe('/preprint/tekq2/v1')
  })

  it('is a 404 for a sub-version that does not exist', async () => {
    expect((await get('/preprint/tekq2/v1.9')).status).toBe(404)
    expect((await get('/preprint/tekq2/v2.1')).status).toBe(404)
  })

  it('normalizes the segment', async () => {
    const res = await get('/preprint/tekq2/1.2')
    expect(res.status).toBe(301)
    expect(res.headers.get('Location')).toBe('/preprint/tekq2/v1.2')
  })
})

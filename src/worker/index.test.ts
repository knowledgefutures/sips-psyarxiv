import { signWebhook } from '@knowledgefutures/sdk/doily/testing'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createTestD1 } from '../test/d1-sqlite'
import worker, { bodyLimitFor } from './index'

const env = {} as Env
const call = (path: string, init?: RequestInit, e: Env = env) =>
  worker.fetch(new Request(`https://next.psyarxiv.org${path}`, init), e, {
    waitUntil: () => {},
  } as unknown as ExecutionContext)

describe('DOI routes with a wrong DOI setting', () => {
  afterEach(() => vi.unstubAllGlobals())

  function setup() {
    vi.stubGlobal('caches', { default: { delete: async () => true } })
    const { d1, sqlite } = createTestD1()
    sqlite
      .prepare(
        `INSERT INTO version_dois (version_id, preprint_id, version, doi, deposit_id, stale, status, mode)
         VALUES ('ver-1', 'abc23', 1, '10.21428/k7f2m9qxa3', 'dep_1', 0, 'pending', 'test')`,
      )
      .run()
    const e = {
      DB: d1,
      APP_URL: 'https://next.psyarxiv.org',
      KF_DOILY_URL: 'https://inst:secret@doily.example/',
      KF_DOILY_WEBHOOK_SECRET: 'hook',
      DOI_PREFIX: '10.31234/',
    } as unknown as Env
    return { e, sqlite }
  }

  it('the status endpoint answers from the rows', async () => {
    const { e } = setup()
    const res = await call('/api/dois/abc23', undefined, e)
    expect(res.status).toBe(200)
    // No registrar with a wrong setting: the page is told not to wait for this DOI.
    expect(await res.json()).toEqual({
      canRegister: false,
      versions: [{ version: 1, state: 'pending', doi: null, test: false }],
      base: null,
    })
  })

  it("the webhook still records Doily's news", async () => {
    const { e, sqlite } = setup()
    const body = JSON.stringify({
      event: 'deposit.registered',
      deposit: {
        id: 'dep_1',
        doi: '10.21428/k7f2m9qxa3',
        url: 'https://next.psyarxiv.org/preprint/abc23/v1',
        title: 'T',
        kind: 'preprint',
        registrar: 'crossref',
        mode: 'test',
        status: 'registered',
        error: null,
        submittedAt: '2026-11-20T10:00:00.000Z',
        registeredAt: '2026-11-20T10:05:00.000Z',
        createdAt: '2026-11-20T09:59:00.000Z',
        updatedAt: '2026-11-20T10:05:00.000Z',
      },
    })
    const res = await call(
      '/api/doi-events',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-doily-signature': await signWebhook(body, 'hook'),
        },
        body,
      },
      e,
    )
    expect(res.status).toBe(204)
    expect(
      sqlite.prepare("SELECT status FROM version_dois WHERE version_id = 'ver-1'").get(),
    ).toEqual({ status: 'registered' })
  })
})

describe('files from another origin', () => {
  it('answers a preflight without reading the session', async () => {
    const res = await call('/files/osf/qup53_v1/2/m.pdf', {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://example.org',
        'Access-Control-Request-Method': 'GET',
        'Access-Control-Request-Headers': 'range',
      },
    })
    expect(res.status).toBe(204)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*')
    expect(res.headers.get('Access-Control-Allow-Headers')).toContain('Range')
  })

  it("answers a preflight for a version's PDF, beside its page", async () => {
    const res = await call('/preprint/qup53/v2.1.pdf', {
      method: 'OPTIONS',
      headers: { Origin: 'https://example.org', 'Access-Control-Request-Method': 'GET' },
    })
    expect(res.status).toBe(204)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*')
  })

  it('sends the origin header on a file response', async () => {
    const res = await call('/files/not-a-hash/m.pdf', {
      headers: { Origin: 'https://example.org' },
    })
    expect(res.status).toBe(404)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*')
    expect(res.headers.get('Access-Control-Expose-Headers')).toContain('Content-Range')
  })
})

describe('static files and SPA pages', () => {
  // What static assets answer with on their own.
  const REVALIDATE = 'public, max-age=0, must-revalidate'
  const assets = {
    fetch: async (req: Request) => {
      const path = new URL(req.url).pathname
      if (path.startsWith('/assets/')) {
        return new Response('x', {
          headers: { 'Content-Type': 'text/javascript', 'Cache-Control': REVALIDATE },
        })
      }
      if (path.startsWith('/brand/')) {
        return new Response('<svg/>', {
          headers: { 'Content-Type': 'image/svg+xml', 'Cache-Control': REVALIDATE },
        })
      }
      return new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } })
    },
  }
  const e = { ASSETS: assets, APP_URL: 'https://next.psyarxiv.org' } as unknown as Env

  // Workers' HTMLRewriter (the shell gets the site's share image), as a pass-through.
  beforeEach(() => {
    vi.stubGlobal(
      'HTMLRewriter',
      class {
        on() {
          return this
        }
        transform(res: Response) {
          return res
        }
      },
    )
  })
  afterEach(() => vi.unstubAllGlobals())

  it('gives SPA pages the security headers', async () => {
    const res = await call('/submit', undefined, e)
    expect(res.status).toBe(200)
    expect(res.headers.get('x-frame-options')).toBe('SAMEORIGIN')
    expect(res.headers.get('strict-transport-security')).toMatch(/max-age/)
  })

  it('caches hashed assets for good and brand files for a week', async () => {
    const js = await call('/assets/index-abc.js', undefined, e)
    expect(js.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    expect(js.headers.get('x-content-type-options')).toBe('nosniff')
    const svg = await call('/brand/favicon.svg', undefined, e)
    expect(svg.headers.get('cache-control')).toBe('public, max-age=604800')
  })

  it('refuses API writes from another origin, and allows its own and server calls', async () => {
    const post = (origin?: string) =>
      call('/api/nothing-here', { method: 'POST', headers: origin ? { Origin: origin } : {} }, e)
    expect((await post('https://staging.psyarxiv.org')).status).toBe(403)
    expect((await post('null')).status).toBe(403)
    expect((await post('https://next.psyarxiv.org')).status).not.toBe(403)
    expect((await post()).status).not.toBe(403)
  })
})

describe('request body caps', () => {
  it('gives a manuscript upload room and everything else a megabyte', () => {
    expect(bodyLimitFor('/api/submissions/abc/file')).toBe(51 * 1024 * 1024)
    expect(bodyLimitFor('/api/admin/news/images')).toBe(11 * 1024 * 1024)
    expect(bodyLimitFor('/api/me/feedback')).toBe(6 * 1024 * 1024)
    expect(bodyLimitFor('/api/usage')).toBe(1024 * 1024)
    expect(bodyLimitFor('/api/submissions/abc/files')).toBe(1024 * 1024)
  })

  it('refuses a larger body by its declared length, before reading it', async () => {
    const res = await call(
      '/api/usage',
      {
        method: 'POST',
        headers: { 'Content-Length': String(5 * 1024 * 1024), Origin: 'https://next.psyarxiv.org' },
        body: 'x',
      },
      { APP_URL: 'https://next.psyarxiv.org' } as unknown as Env,
    )
    expect(res.status).toBe(413)
  })
})

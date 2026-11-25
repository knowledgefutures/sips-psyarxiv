import { signWebhook } from '@knowledgefutures/sdk/doily/testing'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createTestD1 } from '../test/d1-sqlite'
import worker from './index'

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
      DOI_SCHEME: 'serie',
    } as unknown as Env
    return { e, sqlite }
  }

  it('the status endpoint answers from the rows', async () => {
    const { e } = setup()
    const res = await call('/api/dois/abc23', undefined, e)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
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

  it('sends the origin header on a file response', async () => {
    const res = await call('/files/not-a-hash/m.pdf', {
      headers: { Origin: 'https://example.org' },
    })
    expect(res.status).toBe(404)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*')
    expect(res.headers.get('Access-Control-Expose-Headers')).toContain('Content-Range')
  })
})

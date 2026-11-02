import { describe, expect, it } from 'vitest'

import worker from './index'

const env = {} as Env
const call = (path: string, init?: RequestInit) =>
  worker.fetch(new Request(`https://next.psyarxiv.org${path}`, init), env, {} as ExecutionContext)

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

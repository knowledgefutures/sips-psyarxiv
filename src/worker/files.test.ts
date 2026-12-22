import { memoryStorage } from '@knowledgefutures/sdk/storage/testing'
import { Hono } from 'hono'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { Role } from '~/shared/roles'

import type { AppEnv } from './env'
import { copyAccess, disposition, osfCopyUrl, serveOsfCopy, type CopyRow } from './files'
import { HttpError } from './http'
import { setStorageForTests } from './storage'

const copy = (over: Partial<CopyRow> = {}): CopyRow => ({
  r2Key: 'osf/qup53_v1/r2',
  fileName: 'Lynott 2023.txt',
  contentType: 'text/plain',
  versionState: 'published',
  preprintState: 'published',
  filesRemoved: false,
  preprintId: 'qup53',
  version: 1,
  lastRevision: 2,
  ...over,
})

describe('copyAccess', () => {
  it('keeps a withdrawn preprint whose files were removed to admins', () => {
    const row = copy({ versionState: 'withdrawn', preprintState: 'withdrawn', filesRemoved: 1 })
    expect(copyAccess(row, undefined)).toBeNull()
    expect(copyAccess(row, 'author')).toBeNull()
    expect(copyAccess(row, 'moderator')).toBeNull()
    expect(copyAccess(row, 'admin')).toBe('private')
  })

  it('lets anyone read a published version of a published preprint', () => {
    expect(copyAccess(copy(), undefined)).toBe('public')
    expect(copyAccess(copy(), 'author')).toBe('public')
  })

  it('lets anyone read a withdrawn version or preprint', () => {
    expect(copyAccess(copy({ versionState: 'withdrawn' }), undefined)).toBe('public')
    expect(
      copyAccess(copy({ versionState: 'withdrawn', preprintState: 'withdrawn' }), 'author'),
    ).toBe('public')
  })

  it('refuses a copy it does not know, to everyone', () => {
    expect(copyAccess(null, undefined)).toBeNull()
    expect(copyAccess(null, 'admin')).toBeNull()
  })
})

describe('disposition', () => {
  it('never shows HTML or SVG in place', () => {
    expect(disposition('text/html', 'notebook.nb.html')).toMatch(/^attachment;/)
    expect(disposition('image/svg+xml', 'figure.svg')).toMatch(/^attachment;/)
    expect(disposition('application/octet-stream', 'manuscript')).toMatch(/^attachment;/)
  })

  it('shows PDFs and plain text in place', () => {
    expect(disposition('application/pdf', 'a.pdf')).toMatch(/^inline;/)
    expect(disposition('text/plain', 'a.txt')).toMatch(/^inline;/)
  })

  it('gives a plain ASCII name and the full UTF-8 one', () => {
    expect(disposition('application/pdf', 'Müller "draft".pdf')).toBe(
      `inline; filename="M_ller draft.pdf"; filename*=UTF-8''M%C3%BCller%20%22draft%22.pdf`,
    )
  })

  it('is a valid header for any name OSF gives, line breaks included', () => {
    const name = 'Eupsychian Theory:\nReclaiming Maslow — 心理学.pdf'
    expect(
      () => new Headers({ 'content-disposition': disposition('application/pdf', name) }),
    ).not.toThrow()
    expect(() => new Headers({ 'content-disposition': `inline; filename="${name}"` })).toThrow()
  })
})

const store = memoryStorage()
beforeAll(async () => {
  await store.put('osf/qup53_v1/r2', 'Plain text OK.', { contentType: 'text/plain' })
  await store.put('osf/u3saf_v1/r1', '<script>alert(1)</script>', { contentType: 'text/html' })
  setStorageForTests(store)
})
afterAll(() => setStorageForTests(undefined))

/** The route with a stand-in D1 (one row, or none) and the in-memory store, as a given role. */
function app(row: CopyRow | null, role?: Role) {
  const asked: { sql: string; binds: unknown[] }[] = []
  const env = {
    DB: {
      prepare: (sql: string) => ({
        bind: (...binds: unknown[]) => ({
          first: async () => {
            asked.push({ sql, binds })
            return row
          },
        }),
      }),
    },
  }
  const a = new Hono<AppEnv>()
  a.use('*', async (c, next) => {
    if (role) c.set('user', { id: 'u1', role } as AppEnv['Variables']['user'])
    await next()
  })
  a.get('/files/osf/:version/:rev/:name?', serveOsfCopy)
  a.onError((err, c) =>
    err instanceof HttpError ? c.json({ error: err.message }, err.status) : c.json({}, 500),
  )
  return { fetch: (path: string, init?: RequestInit) => a.request(path, init, env), asked }
}

describe('serveOsfCopy', () => {
  it('serves a published text file in place, cached publicly', async () => {
    const { fetch, asked } = app(copy())
    const res = await fetch(osfCopyUrl('qup53_v1', 2, 'Lynott 2023.txt'))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('text/plain')
    expect(res.headers.get('content-disposition')).toMatch(/^inline; filename="Lynott 2023.txt"/)
    expect(res.headers.get('cache-control')).toMatch(/^public/)
    expect(await res.text()).toBe('Plain text OK.')
    expect(asked[0]!.binds).toEqual(['qup53_v1/2'])
  })

  it('answers a Range request with 206', async () => {
    const { fetch } = app(copy())
    const res = await fetch('/files/osf/qup53_v1/2/a.txt', { headers: { Range: 'bytes=0-3' } })
    expect(res.status).toBe(206)
    expect(res.headers.get('content-range')).toBe('bytes 0-3/14')
    expect(await res.text()).toBe('Plai')
  })

  it('answers a range past the end with 416 and the size', async () => {
    const { fetch } = app(copy())
    const res = await fetch('/files/osf/qup53_v1/2/a.txt', { headers: { Range: 'bytes=99-' } })
    expect(res.status).toBe(416)
    expect(res.headers.get('content-range')).toBe('bytes */14')
  })

  it('sends a quoted ETag', async () => {
    const res = await app(copy()).fetch('/files/osf/qup53_v1/2/a.txt')
    expect(res.headers.get('etag')).toMatch(/^"[^"]+"$/)
  })

  it('sends an HTML copy as a download, unsniffed and sandboxed', async () => {
    const { fetch } = app(
      copy({ r2Key: 'osf/u3saf_v1/r1', fileName: 'Flanker.nb.html', contentType: 'text/html' }),
    )
    const res = await fetch('/files/osf/u3saf_v1/1/Flanker.nb.html')
    expect(res.status).toBe(200)
    expect(res.headers.get('content-disposition')).toMatch(/^attachment;/)
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('content-security-policy')).toBe('sandbox')
  })

  it('serves a withdrawn version to anyone, and removed files to admins only', async () => {
    const withdrawn = copy({ versionState: 'withdrawn', preprintState: 'withdrawn' })
    expect((await app(withdrawn).fetch('/files/osf/qup53_v1/2/a.txt')).status).toBe(200)
    const removed = copy({ ...withdrawn, filesRemoved: 1 })
    expect((await app(removed).fetch('/files/osf/qup53_v1/2/a.txt')).status).toBe(404)
    expect((await app(removed, 'moderator').fetch('/files/osf/qup53_v1/2/a.txt')).status).toBe(404)
    const res = await app(removed, 'admin').fetch('/files/osf/qup53_v1/2/a.txt')
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toMatch(/^private/)
  })

  it('answers 404 for an unknown copy or a malformed path, without asking the store', async () => {
    expect((await app(null).fetch('/files/osf/zzzzz_v1/1/a.pdf')).status).toBe(404)
    const bad = app(copy())
    expect((await bad.fetch('/files/osf/qup53/2/a.pdf')).status).toBe(404)
    expect((await bad.fetch('/files/osf/qup53_v1/x/a.pdf')).status).toBe(404)
    expect(bad.asked).toHaveLength(0)
  })
})

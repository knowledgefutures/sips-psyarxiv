import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'

import type { Role } from '~/shared/roles'

import type { AppEnv } from './env'
import { copyAccess, disposition, osfCopyUrl, serveOsfCopy, type CopyRow } from './files'
import { HttpError } from './http'

const copy = (over: Partial<CopyRow> = {}): CopyRow => ({
  r2Key: 'osf/qup53_v1/r2',
  fileName: 'Lynott 2023.pdf',
  contentType: 'application/pdf',
  versionState: 'published',
  preprintState: 'published',
  ...over,
})

describe('copyAccess', () => {
  it('keeps a removed preprint to admins', () => {
    const row = copy({ versionState: 'removed', preprintState: 'removed' })
    expect(copyAccess(row, undefined)).toBeNull()
    expect(copyAccess(row, 'author')).toBeNull()
    expect(copyAccess(row, 'moderator')).toBeNull()
    expect(copyAccess(row, 'admin')).toBe('private')
  })

  it('lets anyone read a published version of a published preprint', () => {
    expect(copyAccess(copy(), undefined)).toBe('public')
    expect(copyAccess(copy(), 'author')).toBe('public')
  })

  it('keeps a withdrawn version to moderators', () => {
    const row = copy({ versionState: 'withdrawn' })
    expect(copyAccess(row, undefined)).toBeNull()
    expect(copyAccess(row, 'author')).toBeNull()
    expect(copyAccess(row, 'moderator')).toBe('private')
    expect(copyAccess(row, 'admin')).toBe('private')
  })

  it('keeps every version of a withdrawn preprint to moderators', () => {
    const row = copy({ versionState: 'withdrawn', preprintState: 'withdrawn' })
    expect(copyAccess(row, 'author')).toBeNull()
    expect(copyAccess(row, 'moderator')).toBe('private')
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
})

/** The route with a stand-in D1 (one row, or none) and R2 bucket, as a given role. */
function app(row: CopyRow | null, role?: Role) {
  const bodies: Record<string, string> = {
    'osf/qup53_v1/r2': '%PDF-1.7 hello',
    'osf/u3saf_v1/r1': '<script>alert(1)</script>',
  }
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
    FILES: {
      get: async (key: string, opts: { range?: Headers }) => {
        const text = bodies[key]
        if (text == null) return null
        const all = new TextEncoder().encode(text)
        const m = /bytes=(\d+)-(\d+)/.exec(opts.range?.get('range') ?? '')
        const [offset, end] = m ? [Number(m[1]), Number(m[2])] : [0, all.length - 1]
        return {
          body: new Blob([all.slice(offset, end + 1)]).stream(),
          size: all.length,
          httpEtag: '"etag"',
          httpMetadata: {},
          ...(m ? { range: { offset, length: end - offset + 1 } } : {}),
        }
      },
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
  it('serves a published PDF in place, cached publicly', async () => {
    const { fetch, asked } = app(copy())
    const res = await fetch(osfCopyUrl('qup53_v1', 2, 'Lynott 2023.pdf'))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('application/pdf')
    expect(res.headers.get('content-disposition')).toMatch(/^inline; filename="Lynott 2023.pdf"/)
    expect(res.headers.get('cache-control')).toMatch(/^public/)
    expect(await res.text()).toBe('%PDF-1.7 hello')
    expect(asked[0]!.binds).toEqual(['qup53_v1/2'])
  })

  it('answers a Range request with 206', async () => {
    const { fetch } = app(copy())
    const res = await fetch('/files/osf/qup53_v1/2/a.pdf', { headers: { Range: 'bytes=0-3' } })
    expect(res.status).toBe(206)
    expect(res.headers.get('content-range')).toBe('bytes 0-3/14')
    expect(await res.text()).toBe('%PDF')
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

  it('hides a withdrawn version from the public and shows it to moderators, privately', async () => {
    const withdrawn = copy({ versionState: 'withdrawn', preprintState: 'withdrawn' })
    expect((await app(withdrawn).fetch('/files/osf/qup53_v1/2/a.pdf')).status).toBe(404)
    expect((await app(withdrawn, 'author').fetch('/files/osf/qup53_v1/2/a.pdf')).status).toBe(404)
    const res = await app(withdrawn, 'moderator').fetch('/files/osf/qup53_v1/2/a.pdf')
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toMatch(/^private/)
  })

  it('answers 404 for an unknown copy or a malformed path, without asking R2', async () => {
    expect((await app(null).fetch('/files/osf/zzzzz_v1/1/a.pdf')).status).toBe(404)
    const bad = app(copy())
    expect((await bad.fetch('/files/osf/qup53/2/a.pdf')).status).toBe(404)
    expect((await bad.fetch('/files/osf/qup53_v1/x/a.pdf')).status).toBe(404)
    expect(bad.asked).toHaveLength(0)
  })
})

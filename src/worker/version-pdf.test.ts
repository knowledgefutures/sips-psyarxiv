// @vitest-environment node
import { memoryStorage } from '@knowledgefutures/sdk/storage/testing'
import { Hono } from 'hono'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import type { Role } from '~/shared/roles'

import { createTestD1 } from '../test/d1-sqlite'
import { getPreprint } from './catalog/search'
import type { AppEnv, WorkerEnv } from './env'
import { serveFile, serveOsfCopy, serveVersionPdf, VERSION_PDF_ROUTE } from './files'
import { HttpError } from './http'
import { setStorageForTests } from './storage'

const HASH = 'a'.repeat(64)
const DOCX = 'b'.repeat(64)
const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

let env: WorkerEnv
let sqlite: ReturnType<typeof createTestD1>['sqlite']

/**
 * `nativ`: v1 a PDF, v2 a Word file. `osf01`: v1 from OSF with three files, the second a Word
 * file and the last its own; v2 from OSF with one.
 */
beforeEach(async () => {
  const t = createTestD1()
  sqlite = t.sqlite
  const history = (n: number) =>
    JSON.stringify(Array.from({ length: n }, (_, i) => ({ n: i + 1, at: null, size: 1, url: 'x' })))
  sqlite.exec(`
    INSERT INTO preprints (id, seq, title, state, current_version, source, author_count)
      VALUES ('nativ', 1, 'Native', 'published', 2, 'native', 0),
             ('osf01', 2, 'From OSF', 'published', 2, 'osf', 0);
    INSERT INTO files (hash, size, mime_type) VALUES ('${HASH}', 5, 'application/pdf'), ('${DOCX}', 5, '${DOCX_TYPE}');
    INSERT INTO preprint_versions (id, preprint_id, version, title, state, file_hash, file_name)
      VALUES ('n1', 'nativ', 1, 'Native', 'published', '${HASH}', 'My paper.pdf'),
             ('n2', 'nativ', 2, 'Native', 'published', '${DOCX}', 'My paper.docx');
    INSERT INTO preprint_versions (id, preprint_id, version, title, state, osf_id, file_history)
      VALUES ('o1', 'osf01', 1, 'From OSF', 'published', 'osf01_v1', '${history(3)}'),
             ('o2', 'osf01', 2, 'From OSF', 'published', 'osf01_v2', '${history(1)}');
  `)
  const store = memoryStorage()
  await store.put(`files/${HASH}`, '%PDF native', { contentType: 'application/pdf' })
  await store.put(`files/${DOCX}`, 'PK docx', { contentType: DOCX_TYPE })
  for (const [v, r, name, type] of [
    ['osf01_v1', 1, 'first.pdf', 'application/pdf'],
    ['osf01_v1', 2, 'second.docx', DOCX_TYPE],
    ['osf01_v1', 3, 'third.pdf', 'application/pdf'],
    ['osf01_v2', 1, 'v2.pdf', 'application/pdf'],
  ] as const) {
    await store.put(`osf/${v}/r${r}`, `%PDF ${v}/${r}`, { contentType: type })
    sqlite
      .prepare(
        `INSERT INTO osf_files (id, preprint_id, osf_version_id, revision, url, status, r2_key, file_name, content_type)
         VALUES (?, 'osf01', ?, ?, 'x', 'done', ?, ?, ?)`,
      )
      .run(`${v}/${r}`, v, r, `osf/${v}/r${r}`, name, type)
  }
  setStorageForTests(store)
  env = { DB: t.d1, APP_URL: 'https://www.psyarxiv.org' } as unknown as WorkerEnv
})
afterAll(() => setStorageForTests(undefined))

function get(path: string, role?: Role, headers: Record<string, string> = {}) {
  const a = new Hono<AppEnv>()
  a.use('*', async (c, next) => {
    if (role) c.set('user', { id: 'u1', role } as AppEnv['Variables']['user'])
    await next()
  })
  a.get('/files/osf/:version/:rev/:name?', serveOsfCopy)
  a.get('/files/:hash/:name?', serveFile)
  a.get(VERSION_PDF_ROUTE, serveVersionPdf)
  a.get('/preprint/:id/:version', (c) => c.text('page'))
  a.onError((err, c) =>
    err instanceof HttpError
      ? c.json({ error: err.message }, err.status)
      : c.text(String(err), 500),
  )
  // A crawler, so nothing is counted: counting needs an execution context.
  return a.request(path, { headers: { 'User-Agent': 'Googlebot', ...headers } }, env)
}

/** Where a request ends up: its Location, or its status. */
const target = async (path: string, role?: Role) => {
  const res = await get(path, role)
  return res.status === 301 ? res.headers.get('location') : res.status
}

describe("a version's PDF beside its page", () => {
  it('serves an upload under its own name', async () => {
    const res = await get('/preprint/nativ/v1.pdf')
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('application/pdf')
    expect(res.headers.get('content-disposition')).toMatch(/^inline; filename="My paper.pdf"/)
    expect(res.headers.get('cache-control')).toBe('public, max-age=86400')
    expect(await res.text()).toBe('%PDF native')
  })

  it("serves an OSF-era version's last file, and its earlier ones by number", async () => {
    expect(await (await get('/preprint/osf01/v1.pdf')).text()).toBe('%PDF osf01_v1/3')
    expect(await (await get('/preprint/osf01/v1.1.pdf')).text()).toBe('%PDF osf01_v1/1')
    expect(await (await get('/preprint/osf01/v2.pdf')).text()).toBe('%PDF osf01_v2/1')
  })

  it('keeps one address per file: the last one is the version itself', async () => {
    expect(await target('/preprint/osf01/v1.3.pdf')).toBe('/preprint/osf01/v1.pdf')
  })

  it('serves a range', async () => {
    const res = await get('/preprint/nativ/v1.pdf', undefined, { Range: 'bytes=0-3' })
    expect(res.status).toBe(206)
    expect(await res.text()).toBe('%PDF')
  })

  it('is a 404 for a file that is not a PDF, and for no such version or file', async () => {
    for (const path of ['nativ/v2.pdf', 'osf01/v1.2.pdf', 'nativ/v1.1.pdf', 'nativ/v9.pdf'])
      expect(await target(`/preprint/${path}`), path).toBe(404)
    expect(await target('/preprint/zzzzz/v1.pdf')).toBe(404)
  })

  it('leaves the pages alone', async () => {
    for (const path of ['v1', 'v1.1', 'v1.docx'])
      expect(await (await get(`/preprint/osf01/${path}`)).text(), path).toBe('page')
  })

  it('serves a withdrawn version to anyone, and removed files to admins only', async () => {
    sqlite.exec(`UPDATE preprints SET state = 'withdrawn' WHERE id = 'nativ'`)
    expect(await target('/preprint/nativ/v1.pdf')).toBe(200)
    sqlite.exec(`UPDATE preprints SET removed_at = '2026-12-01 00:00:00' WHERE id = 'nativ'`)
    expect(await target('/preprint/nativ/v1.pdf')).toBe(404)
    expect(await target('/preprint/nativ/v1.pdf', 'moderator')).toBe(404)
    const res = await get('/preprint/nativ/v1.pdf', 'admin')
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toMatch(/^private/)
  })
})

describe("a public PDF's /files address", () => {
  it('redirects to the one beside the page, keeping the query', async () => {
    expect(await target(`/files/${HASH}/My%20paper.pdf?read=1`)).toBe(
      '/preprint/nativ/v1.pdf?read=1',
    )
    expect(await target('/files/osf/osf01_v1/1/first.pdf')).toBe('/preprint/osf01/v1.1.pdf')
    expect(await target('/files/osf/osf01_v1/3/third.pdf')).toBe('/preprint/osf01/v1.pdf')
    expect(await target('/files/osf/osf01_v2/1/v2.pdf')).toBe('/preprint/osf01/v2.pdf')
  })

  it('still serves other types itself', async () => {
    expect(await target(`/files/${DOCX}/My%20paper.docx`)).toBe(200)
    expect(await target('/files/osf/osf01_v1/2/second.docx')).toBe(200)
  })

  it('does not reveal removed files, and serves them to an admin', async () => {
    sqlite.exec(`UPDATE preprints SET removed_at = '2026-12-01 00:00:00'`)
    for (const path of [`/files/${HASH}/x.pdf`, '/files/osf/osf01_v1/3/third.pdf']) {
      expect(await target(path)).toBe(404)
      expect(await target(path, 'admin')).toBe(200)
    }
  })
})

describe('the record', () => {
  it('links each file where it is served, so every link answers without a redirect', async () => {
    const links: string[] = []
    for (const id of ['nativ', 'osf01']) {
      const rec = (await getPreprint(env, id))!
      links.push(rec.fileUrl!)
      for (const v of rec.versions) links.push(v.fileUrl!, ...v.subVersions.map((s) => s.fileUrl!))
    }
    expect(new Set(links)).toEqual(
      new Set([
        `/files/${DOCX}/My%20paper.docx`,
        '/preprint/nativ/v1.pdf',
        '/preprint/osf01/v2.pdf',
        '/preprint/osf01/v1.pdf',
        '/preprint/osf01/v1.1.pdf',
        '/files/osf/osf01_v1/2/second.docx',
      ]),
    )
    for (const link of links) expect(await target(link), link).toBe(200)
  })
})

// @vitest-environment node
import type { DatabaseSync } from 'node:sqlite'

import { memoryStorage } from '@knowledgefutures/sdk/storage/testing'
import { Hono } from 'hono'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { NewsDraft, NewsNeighbor, NewsPost, NewsSummary } from '~/shared/news'

import { createTestD1 } from '../../test/d1-sqlite'
import type { AppEnv, UserRow, WorkerEnv } from '../env'
import { HttpError } from '../http'
import { setStorageForTests } from '../storage'
import { imageKind, newsAdmin, newsPublic, serveNewsImage } from './news'

const ADMIN = { id: 'admin-1', name: 'Ada Admin', email: 'ada@example.org', role: 'admin' }

let sqlite: DatabaseSync
let env: WorkerEnv
let purged: string[]

const app = () =>
  new Hono<AppEnv>()
    .use('*', async (c, next) => {
      c.set('user', ADMIN as unknown as UserRow)
      await next()
    })
    .route('/api/admin/news', newsAdmin)
    .route('/api/v1/news', newsPublic)
    .get('/files/news/:name', serveNewsImage)
    .onError((err, c) =>
      err instanceof HttpError
        ? c.json({ error: err.message }, err.status)
        : c.json({ error: String(err) }, 500),
    )

const ctx = { waitUntil: () => {}, passThroughOnException: () => {} } as unknown as ExecutionContext
const call = (path: string, init?: RequestInit) => app().request(path, init, env, ctx)
const json = (method: string, body?: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: body === undefined ? null : JSON.stringify(body),
})

async function create(): Promise<NewsDraft> {
  const res = await call('/api/admin/news', { method: 'POST' })
  expect(res.status).toBe(201)
  return ((await res.json()) as { post: NewsDraft }).post
}

async function patch(id: string, body: Record<string, unknown>) {
  return call(`/api/admin/news/${id}`, json('PATCH', body))
}

beforeEach(() => {
  const d1 = createTestD1()
  sqlite = d1.sqlite
  sqlite
    .prepare(`INSERT INTO users (id, email, name, role) VALUES (?, ?, ?, 'admin')`)
    .run(ADMIN.id, ADMIN.email, ADMIN.name)
  env = { DB: d1.d1, APP_URL: 'https://next.psyarxiv.org' } as WorkerEnv
  purged = []
  vi.stubGlobal('caches', {
    default: {
      match: async () => undefined,
      put: async () => {},
      delete: async (req: Request) => {
        purged.push(new URL(req.url).pathname)
        return true
      },
    },
  })
  setStorageForTests(memoryStorage())
})

afterEach(() => {
  vi.unstubAllGlobals()
  setStorageForTests(undefined)
})

describe('the old blog', () => {
  it('is seeded, published, newest first, with excerpts in plain text', async () => {
    const res = await call('/api/v1/news')
    const { posts } = (await res.json()) as { posts: NewsSummary[] }
    expect(posts.length).toBe(28)
    expect(posts[0]!.publishedAt >= posts[1]!.publishedAt).toBe(true)
    for (const p of posts) {
      expect(p.excerpt).not.toMatch(/\*\*|\]\(|&amp;/)
      expect(p).not.toHaveProperty('body')
    }
    const jeff = posts.filter((p) => p.authorName === 'Jeff Hughes')
    expect(jeff.length).toBeGreaterThan(0)
  })
})

describe('writing a post', () => {
  it('starts as a draft nobody else can see', async () => {
    const post = await create()
    expect(post.publishedAt).toBeNull()
    expect(post.authorName).toBe('Ada Admin')
    expect(post.slug).toMatch(/^untitled-/)
    expect((await call(`/api/v1/news/${post.slug}`)).status).toBe(404)
  })

  it('saves each change against the revision it was made to', async () => {
    const post = await create()
    const first = await patch(post.id, { revision: post.revision, title: 'Hello', body: 'One' })
    expect(first.status).toBe(200)
    const saved = ((await first.json()) as { post: NewsDraft }).post
    expect(saved).toMatchObject({ title: 'Hello', body: 'One', revision: post.revision + 1 })
    expect(saved.updatedByName).toBe('Ada Admin')

    // A second tab still at the first revision is refused, and nothing changes.
    const stale = await patch(post.id, { revision: post.revision, body: 'Two' })
    expect(stale.status).toBe(409)
    const now = ((await (await call(`/api/admin/news/${post.id}`)).json()) as { post: NewsDraft })
      .post
    expect(now.body).toBe('One')
  })

  it('refuses an address another post has', async () => {
    const post = await create()
    const res = await patch(post.id, { revision: post.revision, slug: 'introducing-psyarxiv' })
    expect(res.status).toBe(422)
    expect(((await res.json()) as { error: string }).error).toMatch(/already uses/)
    const bad = await patch(post.id, { revision: post.revision, slug: 'Not A Slug' })
    expect(bad.status).toBe(422)
  })

  it('publishes, with neighbors, and unpublishes, logging both and purging the cache', async () => {
    const post = await create()
    const r1 = await patch(post.id, {
      revision: post.revision,
      title: 'Launch day',
      slug: 'launch-day',
      body: 'We are **live**.',
      tags: ['news', 'news', 'launch'],
      publishedAt: '2026-12-03 09:00:00',
    })
    const published = ((await r1.json()) as { post: NewsDraft }).post
    expect(published.tags).toEqual(['news', 'launch'])
    expect(purged).toContain('/api/v1/news/launch-day')
    expect(purged).toContain('/api/v1/news')

    // Scheduled (tomorrow, against SQLite's clock) is not yet public.
    sqlite
      .prepare(`UPDATE news_posts SET published_at = datetime('now', '-1 minute') WHERE id = ?`)
      .run(post.id)
    const res = await call('/api/v1/news/launch-day')
    expect(res.status).toBe(200)
    const {
      post: shown,
      newer,
      older,
    } = (await res.json()) as {
      post: NewsPost
      newer: NewsNeighbor | null
      older: NewsNeighbor | null
    }
    expect(shown.body).toBe('We are **live**.')
    expect(newer).toBeNull()
    expect(older?.slug).toBe('psyarxiv-is-moving-to-a-new-platform')

    const current = (
      (await (await call(`/api/admin/news/${post.id}`)).json()) as { post: NewsDraft }
    ).post
    await patch(post.id, { revision: current.revision, publishedAt: null })
    expect((await call('/api/v1/news/launch-day')).status).toBe(404)

    const kinds = sqlite
      .prepare(
        `SELECT kind FROM events WHERE entity_type = 'news' AND entity_id = ? ORDER BY rowid`,
      )
      .all(post.id)
      .map((r) => (r as { kind: string }).kind)
    expect(kinds).toEqual(['news.created', 'news.published', 'news.unpublished'])
  })

  it('hides a post dated later until its date comes', async () => {
    const post = await create()
    await patch(post.id, {
      revision: post.revision,
      slug: 'later',
      title: 'Later',
      publishedAt: '2099-01-01 00:00:00',
    })
    expect((await call('/api/v1/news/later')).status).toBe(404)
  })

  it('deletes a post', async () => {
    const post = await create()
    expect((await call(`/api/admin/news/${post.id}`, { method: 'DELETE' })).status).toBe(200)
    expect((await call(`/api/admin/news/${post.id}`)).status).toBe(404)
  })
})

describe('images', () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])

  it('knows an image by its bytes, not its name', () => {
    expect(imageKind(PNG)).toBe('png')
    expect(imageKind(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpg')
    expect(imageKind(new TextEncoder().encode('<svg onload=alert(1)>'))).toBeNull()
    expect(imageKind(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 '))).toBe('webp')
  })

  it('stores an upload under its hash and serves it to anyone', async () => {
    const form = new FormData()
    form.append('file', new File([PNG], 'shot.svg', { type: 'image/svg+xml' }))
    const res = await call('/api/admin/news/images', { method: 'POST', body: form })
    expect(res.status).toBe(201)
    const { url } = (await res.json()) as { url: string }
    expect(url).toMatch(/^\/files\/news\/[0-9a-f]{64}\.png$/)
    const img = await call(url)
    expect(img.status).toBe(200)
    expect(img.headers.get('content-type')).toBe('image/png')
    expect(new Uint8Array(await img.arrayBuffer())).toEqual(PNG)
  })

  it('refuses what is not an image', async () => {
    const form = new FormData()
    form.append('file', new File(['<html>'], 'x.png', { type: 'image/png' }))
    expect((await call('/api/admin/news/images', { method: 'POST', body: form })).status).toBe(415)
    expect((await call('/files/news/../secret.png')).status).toBe(404)
  })
})

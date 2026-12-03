/**
 * News (/news): the public list and posts, and the admins' editor behind Staff → News.
 *
 * A post's body is Markdown. The editor saves as the admin types, so a save is a PATCH of the
 * fields that changed, carrying the revision it was made from: a save from a stale copy (the
 * same post open in two tabs, or by two admins) is refused rather than overwriting the other.
 * A published post's saves go live as they happen.
 *
 * Images in posts are uploaded here, kept in the file store at `news/<sha256>.<ext>`, and served
 * to anyone at `/files/news/<sha256>.<ext>`. The old blog's images are static files under
 * `/images/news/`.
 */
import type { Context } from 'hono'
import { Hono } from 'hono'
import { z } from 'zod'

import {
  MAX_NEWS_BODY,
  MAX_NEWS_IMAGE_BYTES,
  MAX_NEWS_SLUG,
  MAX_NEWS_TAGS,
  MAX_NEWS_TITLE,
  NEWS_SLUG,
  newsExcerpt,
  type NewsDraft,
  type NewsNeighbor,
  type NewsPost,
  type NewsSummary,
} from '~/shared/news'

import { edgeCached, POLICIES, purge } from '../cache'
import { sha256Hex } from '../crypto'
import { jsonList } from '../d1'
import { db, readReplica } from '../db'
import type { AppEnv } from '../env'
import { logEvent } from '../events'
import { HttpError, now, readBody } from '../http'
import { files, httpEtag } from '../storage'

const NO_PARAMS = [] as const
const IMAGE_PREFIX = 'news/'

/** Published: a date, and not a later one. */
const LIVE = `published_at IS NOT NULL AND published_at <= datetime('now')`

interface Row {
  id: string
  slug: string
  title: string
  body: string
  authorName: string | null
  tags: string
  publishedAt: string | null
  revision: number
  updatedAt: string
  updatedByName?: string | null
}

const COLUMNS = `p.id, p.slug, p.title, p.body, p.author_name AS authorName, p.tags,
  p.published_at AS publishedAt, p.revision, p.updated_at AS updatedAt`

const summary = (r: Row): NewsSummary => ({
  slug: r.slug,
  title: r.title,
  authorName: r.authorName,
  tags: jsonList(r.tags),
  publishedAt: r.publishedAt!,
  excerpt: newsExcerpt(r.body),
})

const draft = (r: Row): NewsDraft => ({
  id: r.id,
  slug: r.slug,
  title: r.title,
  body: r.body,
  authorName: r.authorName,
  tags: jsonList(r.tags),
  publishedAt: r.publishedAt,
  revision: r.revision,
  updatedAt: r.updatedAt,
  updatedByName: r.updatedByName ?? null,
})

/** The cached public paths a change to a post (at these addresses) can make stale. */
function newsPaths(...slugs: (string | null | undefined)[]): string[] {
  return ['/api/v1/news', ...new Set(slugs.filter(Boolean).map((s) => `/api/v1/news/${s}`))]
}

// --- Public ------------------------------------------------------------------

export const newsPublic = new Hono<AppEnv>()
  .get('/', (c) =>
    edgeCached(
      c,
      POLICIES.record,
      async () => {
        const { results } = await readReplica(c.env)
          .DB.prepare(
            `SELECT ${COLUMNS} FROM news_posts p WHERE ${LIVE} ORDER BY published_at DESC`,
          )
          .all<Row>()
        return c.json({ posts: results.map(summary) })
      },
      c.req.url,
      NO_PARAMS,
    ),
  )

  .get('/:slug', (c) =>
    edgeCached(
      c,
      POLICIES.record,
      async () => {
        const DB = readReplica(c.env).DB
        const r = await DB.prepare(`SELECT ${COLUMNS} FROM news_posts p WHERE slug = ? AND ${LIVE}`)
          .bind(c.req.param('slug'))
          .first<Row>()
        if (!r) throw new HttpError(404, 'No such post')
        const neighbor = (sql: string) =>
          DB.prepare(
            `SELECT slug, title, published_at AS publishedAt FROM news_posts
             WHERE ${LIVE} AND ${sql} LIMIT 1`,
          )
            .bind(r.publishedAt, r.publishedAt, r.id)
            .first<NewsNeighbor>()
        const [newer, older] = await Promise.all([
          neighbor('(published_at > ? OR (published_at = ? AND id > ?)) ORDER BY published_at, id'),
          neighbor(
            '(published_at < ? OR (published_at = ? AND id < ?)) ORDER BY published_at DESC, id DESC',
          ),
        ])
        const post: NewsPost = { ...summary(r), body: r.body, updatedAt: r.updatedAt }
        return c.json({ post, newer, older })
      },
      c.req.url,
      NO_PARAMS,
    ),
  )

// --- Images --------------------------------------------------------------------

const IMAGE_TYPES = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' }
type ImageExt = keyof typeof IMAGE_TYPES

/** What the bytes are, by their signature rather than the name or type the browser gave. */
export function imageKind(b: Uint8Array): ImageExt | null {
  const at = (i: number, ...v: number[]) => v.every((x, j) => b[i + j] === x)
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) return 'png'
  if (at(0, 0xff, 0xd8, 0xff)) return 'jpg'
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return 'gif'
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'webp'
  return null
}

export async function serveNewsImage(c: Context<AppEnv>): Promise<Response> {
  const name = c.req.param('name') ?? ''
  const m = /^([0-9a-f]{64})\.(png|jpg|gif|webp)$/.exec(name)
  if (!m) throw new HttpError(404, 'Not found')
  const obj = await files(c.env).get(IMAGE_PREFIX + name)
  if (!obj) throw new HttpError(404, 'Not found')
  return new Response(obj.body, {
    headers: {
      'Content-Type': IMAGE_TYPES[m[2] as ImageExt],
      'Content-Length': String(obj.size),
      ETag: httpEtag(obj.etag),
      'X-Content-Type-Options': 'nosniff',
      // Named by their bytes, so they never change.
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  })
}

// --- Staff ---------------------------------------------------------------------

const Tags = z.array(z.string().trim().min(1).max(40)).max(MAX_NEWS_TAGS)

const Changes = z.object({
  /** The revision these changes were made to. */
  revision: z.number().int().min(1),
  title: z.string().max(MAX_NEWS_TITLE).optional(),
  slug: z
    .string()
    .trim()
    .max(MAX_NEWS_SLUG)
    .regex(NEWS_SLUG, 'An address is lowercase letters, numbers, and hyphens.')
    .optional(),
  body: z.string().max(MAX_NEWS_BODY).optional(),
  authorName: z.string().trim().max(200).nullable().optional(),
  tags: Tags.optional(),
  /**
   * `YYYY-MM-DD HH:MM:SS` UTC, or `now` for the server's clock (an editor's clock may run ahead,
   * which would leave the post scheduled); null makes it a draft again.
   */
  publishedAt: z
    .union([
      z.literal('now'),
      z.string().regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/, 'A date is YYYY-MM-DD HH:MM:SS.'),
    ])
    .nullable()
    .optional(),
})

async function loadDraft(DB: D1Database, id: string): Promise<NewsDraft> {
  const r = await DB.prepare(
    `SELECT ${COLUMNS}, u.name AS updatedByName FROM news_posts p
     LEFT JOIN users u ON u.id = p.updated_by WHERE p.id = ?`,
  )
    .bind(id)
    .first<Row>()
  if (!r) throw new HttpError(404, 'No such post')
  return draft(r)
}

/** `base`, or `base-2`, `base-3`… whichever no other post has. */
async function freeSlug(DB: D1Database, base: string): Promise<string> {
  const { results } = await DB.prepare(
    `SELECT slug FROM news_posts WHERE slug = ?1 OR slug LIKE ?1 || '-%'`,
  )
    .bind(base)
    .all<{ slug: string }>()
  const taken = new Set(results.map((r) => r.slug))
  let slug = base
  for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`
  return slug
}

const isUniqueViolation = (err: unknown) => /UNIQUE constraint failed/i.test(String(err))

export const newsAdmin = new Hono<AppEnv>()
  .get('/', async (c) => {
    const { results } = await c.env.DB.prepare(
      `SELECT ${COLUMNS}, u.name AS updatedByName FROM news_posts p
       LEFT JOIN users u ON u.id = p.updated_by
       ORDER BY p.published_at IS NOT NULL, p.published_at DESC, p.updated_at DESC`,
    ).all<Row>()
    // The list needs no bodies.
    return c.json({ posts: results.map((r) => ({ ...draft(r), body: '' })) })
  })

  .post('/', async (c) => {
    const user = c.get('user')
    const id = crypto.randomUUID()
    const slug = await freeSlug(c.env.DB, `untitled-${id.slice(0, 6)}`)
    await c.env.DB.prepare(
      `INSERT INTO news_posts (id, slug, author_name, updated_by) VALUES (?, ?, ?, ?)`,
    )
      .bind(id, slug, user.name || null, user.id)
      .run()
    await logEvent(db(c), {
      entityType: 'news',
      entityId: id,
      actorId: user.id,
      kind: 'news.created',
    })
    return c.json({ post: await loadDraft(c.env.DB, id) }, 201)
  })

  .get('/:id', async (c) => c.json({ post: await loadDraft(c.env.DB, c.req.param('id')) }))

  .patch('/:id', async (c) => {
    const user = c.get('user')
    const id = c.req.param('id')
    const body = await readBody(c, Changes)
    const before = await loadDraft(c.env.DB, id)
    if (before.revision !== body.revision) {
      throw new HttpError(
        409,
        `${before.updatedByName ?? 'Someone'} saved this post after you opened it. Reload to see their changes.`,
      )
    }

    const set: Record<string, string | null> = {}
    if (body.title !== undefined) set['title'] = body.title
    if (body.slug !== undefined) set['slug'] = body.slug
    if (body.body !== undefined) set['body'] = body.body
    if (body.authorName !== undefined) set['author_name'] = body.authorName || null
    if (body.tags !== undefined) set['tags'] = JSON.stringify([...new Set(body.tags)])
    if (body.publishedAt !== undefined) {
      set['published_at'] = body.publishedAt === 'now' ? now() : body.publishedAt
    }
    const cols = Object.keys(set)
    if (!cols.length) return c.json({ post: before })

    try {
      const r = await c.env.DB.prepare(
        `UPDATE news_posts SET ${cols.map((k) => `${k} = ?`).join(', ')},
           revision = revision + 1, updated_by = ?, updated_at = ?
         WHERE id = ? AND revision = ?`,
      )
        .bind(...cols.map((k) => set[k]!), user.id, now(), id, body.revision)
        .run()
      if (!r.meta.changes) {
        throw new HttpError(409, 'This post was saved elsewhere a moment ago. Reload to see it.')
      }
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new HttpError(422, `Another post already uses the address “${body.slug}”.`)
      }
      throw err
    }

    const after = await loadDraft(c.env.DB, id)
    if (before.publishedAt !== after.publishedAt) {
      await logEvent(db(c), {
        entityType: 'news',
        entityId: id,
        actorId: user.id,
        kind: after.publishedAt ? 'news.published' : 'news.unpublished',
        data: { slug: after.slug, title: after.title, publishedAt: after.publishedAt },
      })
    }
    if (before.publishedAt || after.publishedAt) {
      await purge(c.env, newsPaths(before.slug, after.slug))
    }
    return c.json({ post: after })
  })

  .delete('/:id', async (c) => {
    const user = c.get('user')
    const before = await loadDraft(c.env.DB, c.req.param('id'))
    await c.env.DB.prepare('DELETE FROM news_posts WHERE id = ?').bind(before.id).run()
    await logEvent(db(c), {
      entityType: 'news',
      entityId: before.id,
      actorId: user.id,
      kind: 'news.deleted',
      data: { slug: before.slug, title: before.title, publishedAt: before.publishedAt },
    })
    if (before.publishedAt) await purge(c.env, newsPaths(before.slug))
    return c.json({ ok: true })
  })

  .post('/images', async (c) => {
    const form = await c.req.formData().catch(() => null)
    const file = form?.get('file')
    if (!file || typeof file === 'string') throw new HttpError(422, 'Attach the image as `file`.')
    if (file.size > MAX_NEWS_IMAGE_BYTES) {
      throw new HttpError(413, `Images can be up to ${MAX_NEWS_IMAGE_BYTES / 1024 / 1024} MB.`)
    }
    const bytes = await file.arrayBuffer()
    const ext = imageKind(new Uint8Array(bytes, 0, Math.min(12, bytes.byteLength)))
    if (!ext) throw new HttpError(415, 'Upload a PNG, JPEG, GIF, or WebP image.')
    const name = `${await sha256Hex(bytes)}.${ext}`
    await files(c.env).put(IMAGE_PREFIX + name, bytes, { contentType: IMAGE_TYPES[ext] })
    return c.json({ url: `/files/news/${name}` }, 201)
  })

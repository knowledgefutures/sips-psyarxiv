/**
 * Share images (`og:image`): `/og/<id>/v<n>.png` for a version of a preprint, `/og/site.png` for
 * every other page (og/card.ts says what they show).
 *
 * Nothing is made ahead of time. A version's image is drawn the first time a link preview asks for
 * it (tens of milliseconds), kept in storage under `og/` and in the edge cache, and served from
 * there after. Its address carries a hash of what it shows (`?h=`), set by the page's meta tags,
 * so a new title or byline is a new address and the old copy is simply never asked for again;
 * with the hash matching, the image is cached for a year. The site image changes with the
 * catalog's counts, so it is drawn at most once a day per data center and not stored.
 */
import { Hono, type Context } from 'hono'

import { recordAtVersion, type PreprintRecord } from '../catalog/search'
import type { AppEnv } from '../env'
import { cardHash, preprintCard, type Card, type YearCount } from '../og/card'
import { files } from '../storage'
import { apiFetch, apiJson } from './pages'

/** Storage keys of drawn images. */
export const OG_PREFIX = 'og/'

const YEAR = 365 * 86_400

/** The renderer and its fonts, loaded on first use: no other request pays for the WebAssembly. */
async function draw(card: Card, years: () => Promise<YearCount[]>): Promise<Uint8Array> {
  const [{ renderCard }, { OG_FONTS }, y] = await Promise.all([
    import('../og/render'),
    import('../og/fonts'),
    years(),
  ])
  return renderCard(card, OG_FONTS, y)
}

function catalogYears(c: Context<AppEnv>): () => Promise<YearCount[]> {
  return async () => {
    const stats = await apiJson<{ byYear?: YearCount[] }>(c, '/api/v1/stats')
    return (stats?.byYear ?? []).map((y) => ({ year: y.year, count: y.count }))
  }
}

function png(body: Uint8Array | ArrayBuffer, maxAge: number): Response {
  return new Response(body as BodyInit, {
    headers: {
      'Content-Type': 'image/png',
      'Cache-Control': `public, max-age=${maxAge}${maxAge >= YEAR ? ', immutable' : ''}`,
    },
  })
}

/** The edge cache (as in cache.ts), where there is one. */
const edge = (): Cache | null =>
  typeof caches === 'undefined' ? null : (caches as unknown as { default: Cache }).default

/**
 * One image: the edge cache, then storage (when `stored`), then drawn and kept in both. `name`
 * identifies what is drawn, hash included.
 */
async function serve(
  c: Context<AppEnv>,
  name: string,
  o: { maxAge: number; stored: boolean; make: () => Promise<Uint8Array> },
): Promise<Response> {
  const cacheKey = new Request(`${c.env.APP_URL}/og-cache/${name}`)
  const cache = edge()
  const hit = await cache?.match(cacheKey)
  // The browser lifetime is this request's (it depends on the hash asked for), not the copy's.
  if (hit) return png(await hit.arrayBuffer(), o.maxAge)

  const keep = (res: Response) => {
    if (cache) c.executionCtx.waitUntil(cache.put(cacheKey, res.clone()))
    return res
  }
  // Storage is a convenience here: without it (or when it fails) the image is simply drawn.
  const store = o.stored ? storeOrNull(c) : null
  if (store) {
    const obj = await store.get(OG_PREFIX + name).catch(() => null)
    if (obj) return keep(png(await obj.arrayBuffer(), o.maxAge))
  }
  const bytes = await o.make()
  if (store) {
    c.executionCtx.waitUntil(
      store
        .put(OG_PREFIX + name, bytes, { contentType: 'image/png' })
        .catch((err: unknown) => console.error('[og] could not store', name, err)),
    )
  }
  return keep(png(bytes, o.maxAge))
}

function storeOrNull(c: Context<AppEnv>): ReturnType<typeof files> | null {
  try {
    return files(c.env)
  } catch {
    return null
  }
}

function site(c: Context<AppEnv>): Promise<Response> {
  const day = new Date().toISOString().slice(0, 10)
  return serve(c, `site-${cardHash({ kind: 'site' })}-${day}.png`, {
    maxAge: 86_400,
    stored: false,
    make: () => draw({ kind: 'site' }, catalogYears(c)),
  })
}

export const og = new Hono<AppEnv>()
  .get('/og/site.png', (c) => site(c))
  .get('/og/:id/:file', async (c) => {
    const id = c.req.param('id')
    const m = /^v(\d{1,4})\.png$/.exec(c.req.param('file'))
    if (!m) return c.text('Not found', 404)
    const n = Number(m[1])
    const { status, data: rec } = await apiFetch<PreprintRecord>(
      c,
      `/api/v1/preprints/${encodeURIComponent(id)}`,
    )
    if (status === 404) return c.text('Not found', 404)
    if (!rec) return c.text('Could not load the preprint', 503)
    // An address under another id form (a version id, a moved preprint) goes to the record's own.
    if (rec.id !== id) return c.redirect(`/og/${rec.id}/v${n}.png`, 301)
    const v = rec.versions.find((x) => x.version === n)
    if (!v) return c.text('Not found', 404)
    const card = preprintCard(rec, recordAtVersion(rec, n) ?? rec, v)
    // Text the fonts can't draw, or nothing left to show: the site image stands in.
    if (!card) return site(c)
    const h = cardHash(card)
    return serve(c, `${rec.id}_v${n}-${h}.png`, {
      // An old or missing hash still gets the current image, but not for long.
      maxAge: c.req.query('h') === h ? YEAR : 3600,
      stored: true,
      make: () => draw(card, catalogYears(c)),
    })
  })

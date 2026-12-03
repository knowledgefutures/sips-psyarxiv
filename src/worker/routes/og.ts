/**
 * Share images (`og:image`): `/og/<id>/<hash>.png` for a preprint's card, `/og/site.png` for every
 * other page (og/card.ts says what they show).
 *
 * The address is the card's own: `<hash>` is a hash of what the card shows (`cardHash`), so the
 * versions of a preprint that keep its title and authors share one image, and a new title or
 * byline is a new address that link previews fetch afresh. An image never changes at its
 * address, so it is cached for a year. A hash none of the preprint's versions has any more (a
 * preview cached before the title changed) is sent to the latest version's image.
 *
 * Nothing is made ahead of time. A card is drawn the first time a link preview asks for it (tens
 * of milliseconds), kept in storage under `og/` and in the edge cache, and served from there
 * after. The site image changes with the catalog's counts, so it is drawn at most once a day per
 * data center and not stored.
 */
import { Hono, type Context } from 'hono'

import { edgeCache } from '../cache'
import { recordAtVersion, type PreprintRecord } from '../catalog/search'
import type { AppEnv } from '../env'
import {
  cardHash,
  imagePath,
  preprintCard,
  rollingWindows,
  SITE_IMAGE_PATH,
  type Card,
  type PreprintCard,
  type Catalog,
  type MonthCount,
} from '../og/card'
import { files } from '../storage'
import { apiFetch, apiJson } from './pages'

/** Storage keys of drawn images. */
const OG_PREFIX = 'og/'

const YEAR = 365 * 86_400

/** The renderer and its fonts, loaded on first use: no other request pays for the WebAssembly. */
async function draw(card: Card, catalog: () => Promise<Catalog>): Promise<Uint8Array> {
  const [{ renderCard }, { OG_FONTS }, cat] = await Promise.all([
    import('../og/render'),
    import('../og/fonts'),
    catalog(),
  ])
  return renderCard(card, OG_FONTS, cat)
}

/** The catalog's counts, from the public stats (edge-cached): rolling years, the total. */
function catalogOf(c: Context<AppEnv>): () => Promise<Catalog> {
  return async () => {
    const stats = await apiJson<{ monthly?: MonthCount[]; totals?: { published?: number } }>(
      c,
      '/api/v1/stats',
    )
    const monthly = stats?.monthly ?? []
    const first = monthly[0]?.month
    return {
      windows: rollingWindows(monthly, new Date()),
      since: first ? Number(first.slice(0, 4)) : null,
      total: stats?.totals?.published ?? 0,
    }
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

/**
 * One image: the edge cache, then storage (when `stored`), then drawn and kept in both. `name`
 * identifies what is drawn.
 */
async function serve(
  c: Context<AppEnv>,
  name: string,
  o: { maxAge: number; stored: boolean; make: () => Promise<Uint8Array> },
): Promise<Response> {
  const cacheKey = new Request(`${c.env.APP_URL}/og-cache/${name}`)
  const cache = edgeCache()
  const hit = await cache?.match(cacheKey)
  if (hit) return hit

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
  let bytes: Uint8Array
  try {
    bytes = await o.make()
  } catch (err) {
    // A preview should never break: the site image stands in, and nothing is kept.
    console.error('[og] could not draw', name, err)
    if (name.startsWith('site-')) throw err
    return new Response(null, {
      status: 302,
      headers: { Location: SITE_IMAGE_PATH, 'Cache-Control': 'no-store' },
    })
  }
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
    make: () => draw({ kind: 'site' }, catalogOf(c)),
  })
}

/** Each version's card, by hash: the versions that look alike share one. */
function cardsOf(rec: PreprintRecord): Map<string, PreprintCard> {
  const out = new Map<string, PreprintCard>()
  for (const v of rec.versions) {
    const card = preprintCard(rec, recordAtVersion(rec, v.version) ?? rec, v)
    if (card) out.set(cardHash(card), card)
  }
  return out
}

export const og = new Hono<AppEnv>()
  .get('/og/site.png', (c) => site(c))
  .get('/og/:id/:file', async (c) => {
    const id = c.req.param('id')
    const m = /^([0-9a-z]{1,16})\.png$/.exec(c.req.param('file'))
    if (!m) return c.text('Not found', 404)
    const hash = m[1]!
    const { status, data: rec } = await apiFetch<PreprintRecord>(
      c,
      `/api/v1/preprints/${encodeURIComponent(id)}`,
    )
    if (status === 404) return c.text('Not found', 404)
    if (!rec) return c.text('Could not load the preprint', 503)
    const card = rec.id === id ? cardsOf(rec).get(hash) : undefined
    if (!card) {
      // An old address, or the preprint under another id: its latest version's image, which
      // may be the site's.
      const v = rec.versions.find((x) => x.version === rec.version)
      const latest = v ? preprintCard(rec, rec, v) : null
      return new Response(null, {
        status: 302,
        headers: { Location: imagePath(rec.id, latest), 'Cache-Control': 'public, max-age=3600' },
      })
    }
    return serve(c, `${rec.id}-${hash}.png`, {
      maxAge: YEAR,
      stored: true,
      make: () => draw(card, catalogOf(c)),
    })
  })

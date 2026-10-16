/**
 * The public API, `/api/v1` (crum Q10). Read-only, anonymous, CORS-open, documented at /api
 * and described by `/api/v1/openapi.json`.
 *
 * The site reads the catalog through these same endpoints, so what metascientists get is what
 * the site is built on — nothing the browser sees is unavailable to a script.
 *
 * Responses are cached at the edge for a few minutes (the catalog changes when a moderator
 * accepts something, not per request). Exports (`format=`) return up to 1,000 records per
 * request; for everything, use the yearly dumps.
 */
import { Hono, type Context } from 'hono'
import { cors } from 'hono/cors'

import { listDumps, DUMP_PREFIX } from '../catalog/dumps'
import { EXPORT_FORMATS, EXPORT_TYPES, render, type ExportFormat } from '../catalog/export'
import { openApiSpec } from '../catalog/openapi'
import {
  getAuthor,
  getPreprint,
  search,
  SORTS,
  subjectTree,
  type SearchParams,
  type Sort,
} from '../catalog/search'
import type { AppEnv } from '../env'
import { HttpError, intParam } from '../http'

const EDGE_TTL = 300

/** Parse the shared search query string. Exported for the site's own routes. */
export function searchParams(c: Context<AppEnv>): SearchParams {
  const qs = (k: string) => c.req.query(k)?.trim() || undefined
  const list = (k: string) => {
    const all = c.req.queries(k) ?? []
    const vals = all
      .flatMap((v) => v.split(','))
      .map((v) => v.trim())
      .filter(Boolean)
    return vals.length ? vals : undefined
  }
  const year = (k: string) => {
    const n = Number(qs(k))
    return Number.isInteger(n) && n > 1900 && n < 3000 ? n : undefined
  }
  const date = (k: string) => {
    const v = qs(k)
    if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new HttpError(400, `${k} must be YYYY-MM-DD`)
    return v
  }
  const bool = (k: string) => (['1', 'true', 'yes'].includes(qs(k) ?? '') ? true : undefined)
  const sort = qs('sort') as Sort | undefined
  if (sort && !SORTS.includes(sort)) {
    throw new HttpError(400, `sort must be one of ${SORTS.join(', ')}`)
  }
  const state = qs('state')
  if (state && !['published', 'withdrawn', 'all'].includes(state)) {
    throw new HttpError(400, 'state must be published, withdrawn or all')
  }
  return {
    q: qs('q'),
    subject: list('subject'),
    license: list('license'),
    yearFrom: year('year_from'),
    yearTo: year('year_to'),
    from: date('from'),
    to: date('to'),
    hasData: bool('has_data'),
    hasPrereg: bool('has_prereg'),
    author: qs('author'),
    language: qs('language'),
    state: state as SearchParams['state'],
    sort,
    page: intParam(qs('page'), 1, 100_000) || 1,
    perPage: intParam(qs('per_page'), 20, 100) || 20,
    facets: bool('facets'),
  }
}

/** Serve from the edge cache when we can; store what we computed when we couldn't. */
async function cached(c: Context<AppEnv>, compute: () => Promise<Response>): Promise<Response> {
  // Signed-in readers can see nothing extra here, but keep their requests out of the cache key
  // space anyway: a cache keyed on URL must only ever hold anonymous responses.
  if (c.get('user')) return compute()
  const cache = (caches as unknown as { default: Cache }).default
  const key = new Request(c.req.url, { method: 'GET' })
  const hit = await cache.match(key)
  if (hit) return hit
  const res = await compute()
  if (res.ok) {
    res.headers.set('Cache-Control', `public, max-age=${EDGE_TTL}`)
    c.executionCtx.waitUntil(cache.put(key, res.clone()))
  }
  return res
}

function exportResponse(format: ExportFormat, body: string, filename: string): Response {
  const t = EXPORT_TYPES[format]
  return new Response(body, {
    headers: {
      'Content-Type': t.mime,
      'Content-Disposition': `attachment; filename="${filename}.${t.ext}"`,
    },
  })
}

function exportFormat(c: Context<AppEnv>): ExportFormat | null {
  const f = c.req.query('format')
  if (!f || f === 'json') return null
  if (!EXPORT_FORMATS.includes(f as ExportFormat)) {
    throw new HttpError(400, `format must be json, ${EXPORT_FORMATS.join(', ')}`)
  }
  return f as ExportFormat
}

export const v1 = new Hono<AppEnv>()
  .use('*', cors({ origin: '*', allowMethods: ['GET', 'HEAD', 'OPTIONS'], maxAge: 86400 }))

  .get('/', (c) =>
    c.json({
      name: 'PsyArXiv API',
      version: 'v1',
      docs: `${c.env.APP_URL}/api`,
      openapi: `${c.env.APP_URL}/api/v1/openapi.json`,
      endpoints: {
        preprints: '/api/v1/preprints',
        preprint: '/api/v1/preprints/{id}',
        author: '/api/v1/authors/{id}',
        subjects: '/api/v1/subjects',
        licenses: '/api/v1/licenses',
        stats: '/api/v1/stats',
        dumps: '/api/v1/dumps',
      },
    }),
  )

  .get('/openapi.json', (c) => c.json(openApiSpec(c.env.APP_URL)))

  .get('/preprints', (c) =>
    cached(c, async () => {
      const format = exportFormat(c)
      const p = searchParams(c)
      if (format) {
        // Exports may take a bigger page: a systematic review exports hundreds at once (A5).
        p.perPage = intParam(c.req.query('per_page'), 1000, 1000) || 1000
        p.facets = false
        const r = await search(c.env, p)
        return exportResponse(format, render(format, r.results, c.env.APP_URL), 'psyarxiv-search')
      }
      const r = await search(c.env, p)
      return c.json({
        ...r,
        links: pageLinks(c.req.url, r.page, r.perPage, r.total),
      })
    }),
  )

  .get('/preprints/:id', (c) =>
    cached(c, async () => {
      const rec = await getPreprint(c.env, c.req.param('id'))
      if (!rec) throw new HttpError(404, 'No such preprint')
      const format = exportFormat(c)
      if (format)
        return exportResponse(format, render(format, [rec], c.env.APP_URL), `psyarxiv-${rec.id}`)
      // A withdrawn preprint is a tombstone: metadata and reason, no file.
      if (rec.state === 'withdrawn') {
        return c.json({
          ...rec,
          fileUrl: null,
          versions: rec.versions.map((v) => ({ ...v, fileUrl: null })),
        })
      }
      return c.json(rec)
    }),
  )

  .get('/preprints/:id/versions', (c) =>
    cached(c, async () => {
      const rec = await getPreprint(c.env, c.req.param('id'))
      if (!rec) throw new HttpError(404, 'No such preprint')
      return c.json({ id: rec.id, currentVersion: rec.version, versions: rec.versions })
    }),
  )

  .get('/authors/:id', (c) =>
    cached(c, async () => {
      const a = await getAuthor(c.env, c.req.param('id'))
      if (!a) throw new HttpError(404, 'No such author')
      return c.json(a)
    }),
  )

  .get('/subjects', (c) => cached(c, async () => c.json({ subjects: await subjectTree(c.env) })))

  .get('/licenses', (c) =>
    cached(c, async () => {
      const { results } = await c.env.DB.prepare(
        `SELECT l.id, l.name, l.short_name AS shortName, l.url, l.selectable,
           (SELECT count(*) FROM preprints p WHERE p.license_id = l.id AND p.state = 'published') AS count
         FROM licenses l ORDER BY count DESC`,
      ).all()
      return c.json({ licenses: results.map((l) => ({ ...l, selectable: !!l['selectable'] })) })
    }),
  )

  .get('/stats', (c) => cached(c, async () => c.json(await stats(c))))

  .get('/dumps', async (c) => c.json({ dumps: await listDumps(c.env) }))

  .get('/dumps/:name', async (c) => {
    const name = c.req.param('name')
    if (!/^psyarxiv-\d{4}\.jsonl\.gz$/.test(name)) throw new HttpError(404, 'No such dump')
    const obj = await c.env.FILES.get(DUMP_PREFIX + name)
    if (!obj) throw new HttpError(404, 'No such dump')
    return new Response(obj.body, {
      headers: {
        'Content-Type': 'application/gzip',
        'Content-Length': String(obj.size),
        'Content-Disposition': `attachment; filename="${name}"`,
        'Cache-Control': 'public, max-age=3600',
        ETag: obj.httpEtag,
      },
    })
  })

function pageLinks(url: string, page: number, perPage: number, total: number) {
  const u = new URL(url)
  const at = (n: number) => {
    u.searchParams.set('page', String(n))
    return u.pathname + u.search
  }
  const last = Math.max(1, Math.ceil(total / perPage))
  return {
    self: at(page),
    first: at(1),
    last: at(last),
    next: page < last ? at(page + 1) : null,
    prev: page > 1 ? at(page - 1) : null,
  }
}

async function stats(c: Context<AppEnv>) {
  const [totals, byYear, monthly, topSubjects, licenses] = await c.env.DB.batch([
    c.env.DB.prepare(
      `SELECT
         sum(state = 'published') AS published,
         sum(state = 'withdrawn') AS withdrawn,
         sum(data_status = 'available' AND state = 'published') AS withData,
         sum(prereg_status = 'available' AND state = 'published') AS withPrereg,
         sum(publication_doi IS NOT NULL AND state = 'published') AS withPublicationDoi,
         (SELECT count(*) FROM people) AS authors,
         min(first_posted_at) AS firstPosted, max(version_posted_at) AS lastPosted
       FROM preprints`,
    ),
    c.env.DB.prepare(
      `SELECT CAST(substr(first_posted_at, 1, 4) AS INTEGER) AS year, count(*) AS count
       FROM preprints WHERE state = 'published' AND first_posted_at IS NOT NULL
       GROUP BY year ORDER BY year`,
    ),
    c.env.DB.prepare(
      `SELECT substr(first_posted_at, 1, 7) AS month, count(*) AS count
       FROM preprints WHERE state = 'published' AND first_posted_at IS NOT NULL
       GROUP BY month ORDER BY month`,
    ),
    c.env.DB.prepare(
      `SELECT s.id, s.name, count(*) AS count FROM preprint_subjects ps
       JOIN subjects s ON s.id = ps.subject_id JOIN preprints p ON p.id = ps.preprint_id
       WHERE p.state = 'published' AND s.depth = 0 GROUP BY s.id ORDER BY count DESC LIMIT 15`,
    ),
    c.env.DB.prepare(
      `SELECT l.id, l.short_name AS name, count(*) AS count FROM preprints p
       JOIN licenses l ON l.id = p.license_id WHERE p.state = 'published'
       GROUP BY l.id ORDER BY count DESC`,
    ),
  ])
  return {
    totals: totals!.results[0],
    byYear: byYear!.results,
    monthly: monthly!.results,
    topSubjects: topSubjects!.results,
    licenses: licenses!.results,
  }
}

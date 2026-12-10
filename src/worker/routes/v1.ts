/**
 * The public API, `/api/v1`. Read-only, anonymous, CORS-open, documented at /api
 * and described by `/api/v1/openapi.json`.
 *
 * The site reads the catalog through these same endpoints, so what metascientists get is what
 * the site is built on — nothing the browser sees is unavailable to a script.
 *
 * Responses are served from the edge cache with stale-while-revalidate (../cache.ts): listings
 * are at most a minute behind the database, records five minutes, and a reader almost never
 * waits on D1. Nothing here depends on who is asking, so signed-in requests share the cache.
 * Reads go to the nearest D1 replica (Sessions API). Exports (`format=`) return up to 1,000
 * records per request; for everything, use the yearly dumps.
 */
import { Hono, type Context } from 'hono'
import { cors } from 'hono/cors'

import { citationDoi } from '~/shared/dois'
import { lastPage, MAX_PAGED_RESULTS, pastPagingLimit } from '~/shared/paging'

import { cacheKey, edgeCached, POLICIES } from '../cache'
import { aggregate, store, storedAggregate } from '../catalog/aggregates'
import { listDumps, DUMP_PREFIX } from '../catalog/dumps'
import { EXPORT_FORMATS, EXPORT_TYPES, render, type ExportFormat } from '../catalog/export'
import { suggestKeywords } from '../catalog/keywords'
import { openApiSpec } from '../catalog/openapi'
import { normalizeQuery } from '../catalog/query'
import {
  getAuthor,
  getPreprint,
  publicRecord,
  recordAtVersion,
  search,
  SORTS,
  subjectTree,
  type SearchParams,
  type Sort,
} from '../catalog/search'
import { computeStats, isCurrentStats } from '../catalog/stats'
import { readReplica } from '../db'
import type { AppEnv } from '../env'
import { HttpError, intParam, now } from '../http'
import { files, httpEtag } from '../storage'
import { usageStats } from '../usage'
import { newsPublic } from './news'

/**
 * The query parameters each route reads, and so the only ones in its cache key (`cacheKey`):
 * anything else a link carries (`utm_source`, `fbclid`) shares the entry. A parameter read here
 * and left out of its list would serve one answer for every value, so keep them in step;
 * v1.test.ts checks `searchParams` against `SEARCH_PARAMS`.
 */
export const SEARCH_PARAMS = [
  'q',
  'subject',
  'license',
  'year_from',
  'year_to',
  'from',
  'to',
  'has_data',
  'has_prereg',
  'author',
  'language',
  'state',
  'sort',
  'page',
  'per_page',
  'facets',
  'format',
] as const
const RECORD_PARAMS = ['format'] as const
const KEYWORD_PARAMS = ['q'] as const
const NO_PARAMS = [] as const

/**
 * The search's URL with `q` in the form it runs in (`normalizeQuery`), so `Memory` and
 * `memory ` share one cache entry and one set of page links.
 */
export function searchKeyUrl(url: string): string {
  const u = new URL(url)
  const q = normalizeQuery(u.searchParams.get('q') ?? undefined)
  if (q) u.searchParams.set('q', q)
  else u.searchParams.delete('q')
  return u.toString()
}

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
  /** A filter that can be asked either way: true, false, or (left out) not filtered. */
  const either = (k: string) => {
    const v = qs(k)?.toLowerCase()
    if (v == null) return undefined
    if (['1', 'true', 'yes'].includes(v)) return true
    if (['0', 'false', 'no'].includes(v)) return false
    throw new HttpError(400, `${k} must be true or false`)
  }
  const sort = qs('sort') as Sort | undefined
  if (sort && !SORTS.includes(sort)) {
    throw new HttpError(400, `sort must be one of ${SORTS.join(', ')}`)
  }
  const state = qs('state')
  if (state && !['published', 'withdrawn', 'all'].includes(state)) {
    throw new HttpError(400, 'state must be published, withdrawn, or all')
  }
  return {
    q: normalizeQuery(qs('q')),
    subject: list('subject'),
    license: list('license'),
    yearFrom: year('year_from'),
    yearTo: year('year_to'),
    from: date('from'),
    to: date('to'),
    hasData: either('has_data'),
    hasPrereg: either('has_prereg'),
    author: qs('author'),
    language: qs('language'),
    state: state as SearchParams['state'],
    sort,
    page: intParam(qs('page'), 1, 100_000) || 1,
    // 0: the total (and facets) alone, without ranking a list nobody reads.
    perPage: qs('per_page') === '0' ? 0 : intParam(qs('per_page'), 20, 100) || 20,
    facets: bool('facets'),
  }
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
        version: '/api/v1/preprints/{id}/versions/{n}',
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
    edgeCached(
      c,
      POLICIES.list,
      async () => {
        const format = exportFormat(c)
        const p = searchParams(c)
        if (format) {
          // Exports may take a bigger page: a systematic review exports hundreds at once.
          p.perPage = intParam(c.req.query('per_page'), 1000, 1000) || 1000
          p.facets = false
          checkDepth(p.page ?? 1, p.perPage)
          const r = await search(readReplica(c.env), p)
          return exportResponse(format, render(format, r.results, c.env.APP_URL), 'psyarxiv-search')
        }
        checkDepth(p.page ?? 1, p.perPage ?? 20)
        const r = await search(readReplica(c.env), p)
        return c.json({
          ...r,
          // From the key, not the request: the links are stored for every request sharing it.
          links: r.perPage
            ? pageLinks(
                cacheKey(c.env, searchKeyUrl(c.req.url), SEARCH_PARAMS).url,
                r.page,
                r.perPage,
                r.total,
              )
            : null,
        })
      },
      searchKeyUrl(c.req.url),
      SEARCH_PARAMS,
    ),
  )

  .get('/preprints/:id', (c) =>
    edgeCached(
      c,
      POLICIES.record,
      async () => {
        const found = await getPreprint(readReplica(c.env), c.req.param('id'))
        if (!found) throw new HttpError(404, 'No such preprint')
        // A withdrawn preprint is shown whole, files included unless they were removed.
        const rec = publicRecord(found)
        const format = exportFormat(c)
        if (format) {
          // A citation of the work (the latest version) names its base DOI once real.
          const cited =
            format === 'ris' || format === 'bibtex'
              ? { ...rec, doi: citationDoi(true, rec.baseDoi, rec.doi) }
              : rec
          return exportResponse(
            format,
            render(format, [cited], c.env.APP_URL),
            `psyarxiv-${rec.id}`,
          )
        }
        return c.json(rec)
      },
      c.req.url,
      RECORD_PARAMS,
    ),
  )

  .get('/preprints/:id/versions', (c) =>
    edgeCached(
      c,
      POLICIES.record,
      async () => {
        const found = await getPreprint(readReplica(c.env), c.req.param('id'))
        if (!found) throw new HttpError(404, 'No such preprint')
        const rec = publicRecord(found)
        return c.json({ id: rec.id, currentVersion: rec.version, versions: rec.versions })
      },
      c.req.url,
      NO_PARAMS,
    ),
  )

  // One version's record: its own authors, license, statements and DOI. Exports cite it.
  // `:n` as a version is written, `2` or `v2`: `02`, `2.0` and `0x2` would each be the same
  // record under another cache entry.
  .get('/preprints/:id/versions/:n{[vV]?[1-9][0-9]{0,3}}', (c) =>
    edgeCached(
      c,
      POLICIES.record,
      async () => {
        const n = Number(c.req.param('n').replace(/^v/i, ''))
        const found = await getPreprint(readReplica(c.env), c.req.param('id'))
        const rec = found && Number.isInteger(n) ? recordAtVersion(publicRecord(found), n) : null
        if (!rec) throw new HttpError(404, found ? 'No such version' : 'No such preprint')
        const format = exportFormat(c)
        if (format)
          return exportResponse(
            format,
            render(format, [rec], c.env.APP_URL),
            `psyarxiv-${rec.id}-v${rec.version}`,
          )
        return c.json(rec)
      },
      c.req.url,
      RECORD_PARAMS,
    ),
  )

  .get('/authors/:id', (c) =>
    edgeCached(
      c,
      POLICIES.record,
      async () => {
        const a = await getAuthor(readReplica(c.env), c.req.param('id'))
        if (!a) throw new HttpError(404, 'No such author')
        return c.json(a)
      },
      c.req.url,
      NO_PARAMS,
    ),
  )

  .get('/subjects', (c) =>
    edgeCached(
      c,
      POLICIES.reference,
      async () => c.json({ subjects: await subjectTree(readReplica(c.env)) }),
      c.req.url,
      NO_PARAMS,
    ),
  )

  .get('/licenses', (c) =>
    edgeCached(
      c,
      POLICIES.reference,
      async () => {
        // Counts come from the stored stats (the cron recomputes them), not a live count per
        // license: a data center's cache miss recounted every published preprint, 1.6 s of D1
        // each, and six at once helped overload it on 2026-12-07 10:02 and 12:30.
        const db = readReplica(c.env).DB
        const [{ results }, stats] = await Promise.all([
          db
            .prepare(
              'SELECT l.id, l.name, l.short_name AS shortName, l.url, l.selectable FROM licenses l',
            )
            .all<{ id: string; name: string; shortName: string | null; url: string | null }>(),
          storedAggregate<{ licenses?: { id: string; count: number }[] }>(db, 'stats'),
        ])
        let counts: Map<string, number>
        if (stats?.licenses) {
          counts = new Map(stats.licenses.map((l) => [l.id, l.count]))
        } else {
          // Before the cron has stored the stats (a new database): count, as before.
          const live = await db
            .prepare(
              `SELECT license_id AS id, count(*) AS count FROM preprints
               WHERE state = 'published' AND license_id IS NOT NULL GROUP BY license_id`,
            )
            .all<{ id: string; count: number }>()
          counts = new Map(live.results.map((l) => [l.id, l.count]))
        }
        const licenses = results
          .map((l) => ({
            ...l,
            selectable: !!(l as { selectable?: unknown }).selectable,
            count: counts.get(l.id) ?? 0,
          }))
          .sort((a, b) => b.count - a.count)
        return c.json({ licenses })
      },
      c.req.url,
      NO_PARAMS,
    ),
  )

  // News posts, for /news. Not part of the documented API.
  .route('/news', newsPublic)

  // SIPS's member institutions, for /about. Not part of the documented API.
  .get('/members', (c) =>
    edgeCached(
      c,
      POLICIES.reference,
      async () => {
        const { results } = await readReplica(c.env)
          .DB.prepare('SELECT id, name, url FROM member_institutions ORDER BY position, name')
          .all()
        return c.json({ members: results })
      },
      c.req.url,
      NO_PARAMS,
    ),
  )

  .get('/stats', (c) =>
    edgeCached(
      c,
      POLICIES.list,
      async () => {
        const db = readReplica(c.env).DB
        const [usage, stats] = await Promise.all([
          aggregate(db, 'usage', () => usageStats(db)),
          aggregate(db, 'stats', () => computeStats(db)).then(async (v) => {
            if (isCurrentStats(v)) return v
            const fresh = await computeStats(db)
            await store(db, 'stats', fresh, now())
            return fresh
          }),
        ])
        // `usage` last: a `stats` stored before the split still carries an old copy.
        return c.json({ ...stats, usage })
      },
      c.req.url,
      NO_PARAMS,
    ),
  )

  .get('/keywords', (c) =>
    edgeCached(
      c,
      POLICIES.reference,
      async () =>
        c.json({
          keywords: await suggestKeywords(readReplica(c.env).DB, c.req.query('q') ?? ''),
        }),
      c.req.url,
      KEYWORD_PARAMS,
    ),
  )

  .get('/dumps', (c) =>
    edgeCached(
      c,
      POLICIES.reference,
      async () => c.json({ dumps: await listDumps(c.env) }),
      c.req.url,
      NO_PARAMS,
    ),
  )

  .get('/dumps/:name', async (c) => {
    const name = c.req.param('name')
    if (!/^psyarxiv-\d{4}\.jsonl\.gz$/.test(name)) throw new HttpError(404, 'No such dump')
    const obj = await files(c.env).get(DUMP_PREFIX + name)
    if (!obj) throw new HttpError(404, 'No such dump')
    return new Response(obj.body, {
      headers: {
        'Content-Type': 'application/gzip',
        'Content-Length': String(obj.size),
        'Content-Disposition': `attachment; filename="${name}"`,
        'Cache-Control': 'public, max-age=3600',
        ETag: httpEtag(obj.etag),
      },
    })
  })

/** Refuse a page past `MAX_PAGED_RESULTS`: OFFSET reads every row before it. */
function checkDepth(page: number, perPage: number): void {
  if (pastPagingLimit(page, perPage)) {
    throw new HttpError(
      400,
      `Pages stop at ${MAX_PAGED_RESULTS.toLocaleString('en-US')} results. Narrow the search, change the sort, or use the yearly bulk files (/api/v1/dumps) for everything.`,
    )
  }
}

function pageLinks(url: string, page: number, perPage: number, total: number) {
  const u = new URL(url)
  const at = (n: number) => {
    u.searchParams.set('page', String(n))
    return u.pathname + u.search
  }
  // Never a page past the paging limit (`checkDepth`).
  const last = lastPage(total, perPage)
  return {
    self: at(page),
    first: at(1),
    last: at(last),
    next: page < last ? at(page + 1) : null,
    prev: page > 1 ? at(page - 1) : null,
  }
}

/**
 * Sitemaps for search engines, served only where the site is indexed (robots.ts).
 * `/sitemap.xml` is an index: the site's own pages, then every posted and withdrawn
 * preprint's latest version in files of at most 40,000 URLs (the protocol allows 50,000). Purged
 * preprints are left out. Each file is edge-cached like other reference data, so a crawl costs
 * one D1 read per file every quarter hour at most.
 *
 * A file holds a fixed range of `seq` (the catalog's running number), so a preprint keeps its
 * file as the catalog grows, each file reads only its own rows by the index on `seq`, and a
 * number past the catalog's end reads nothing. They were pages of the whole list before
 * (`OFFSET`), and any number past the end read every preprint to answer 404, uncached.
 */
import { Hono, type Context } from 'hono'

import { edgeCached, POLICIES } from '../cache'
import { readReplica } from '../db'
import type { AppEnv } from '../env'
import { HttpError } from '../http'
import { isIndexable } from '../robots'

export const SITEMAP_CHUNK = 40_000

const PAGES = [
  '/',
  '/search',
  '/subjects',
  '/submit',
  '/about',
  '/about/workflow',
  '/about/policies',
  '/about/accessibility',
  '/about/faq',
  '/api',
  '/news',
  '/stats',
]

const SHOWN = `state IN ('published', 'withdrawn') AND purged_at IS NULL`

/** How many preprint files a catalog whose highest `seq` is `maxSeq` has. */
export function sitemapFiles(maxSeq: number): number {
  return Math.max(1, Math.ceil(maxSeq / SITEMAP_CHUNK))
}

/** The `seq` range of file `n` (from 1): above `after`, up to and including `upTo`. */
export function sitemapRange(n: number): { after: number; upTo: number } {
  return { after: (n - 1) * SITEMAP_CHUNK, upTo: n * SITEMAP_CHUNK }
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function xml(body: string): Response {
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n${body}\n`, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8' },
  })
}

function requireIndexing(c: Context<AppEnv>): void {
  if (!isIndexable(c.env, c.req.url)) throw new HttpError(404, 'Not found')
}

export function urlset(urls: { loc: string; lastmod?: string | null }[]): string {
  const items = urls
    .map(
      (u) =>
        `<url><loc>${esc(u.loc)}</loc>${u.lastmod ? `<lastmod>${esc(u.lastmod)}</lastmod>` : ''}</url>`,
    )
    .join('\n')
  return `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${items}\n</urlset>`
}

export const sitemap = new Hono<AppEnv>()
  .get('/sitemap.xml', (c) => {
    requireIndexing(c)
    return edgeCached(
      c,
      POLICIES.reference,
      async () => {
        const row = await readReplica(c.env)
          .DB.prepare('SELECT max(seq) AS n FROM preprints')
          .first<{ n: number | null }>()
        const chunks = sitemapFiles(row?.n ?? 0)
        const base = c.env.APP_URL
        const maps = [
          `${base}/sitemaps/pages.xml`,
          ...Array.from({ length: chunks }, (_, i) => `${base}/sitemaps/preprints-${i + 1}.xml`),
        ]
        return xml(
          `<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${maps
            .map((m) => `<sitemap><loc>${esc(m)}</loc></sitemap>`)
            .join('\n')}\n</sitemapindex>`,
        )
      },
      c.req.url,
      [],
    )
  })

  .get('/sitemaps/pages.xml', (c) => {
    requireIndexing(c)
    return xml(urlset(PAGES.map((p) => ({ loc: `${c.env.APP_URL}${p === '/' ? '' : p}` }))))
  })

  // No leading zeros: `preprints-01.xml` would be the same file under another cache key.
  .get('/sitemaps/:file{preprints-[1-9][0-9]{0,3}\\.xml}', (c) => {
    requireIndexing(c)
    const n = Number(c.req.param('file').replace(/\D/g, ''))
    const { after, upTo } = sitemapRange(n)
    return edgeCached(
      c,
      POLICIES.reference,
      async () => {
        // `+state`: by the index on `seq`, already in order, not the one on `state` and a sort.
        const { results } = await readReplica(c.env)
          .DB.prepare(
            `SELECT id, current_version AS v, substr(coalesce(modified_at, version_posted_at), 1, 10) AS lastmod
           FROM preprints WHERE seq > ? AND seq <= ? AND +${SHOWN} ORDER BY seq`,
          )
          .bind(after, upTo)
          .all<{ id: string; v: number; lastmod: string | null }>()
        if (!results.length && n > 1) throw new HttpError(404, 'Not found')
        return xml(
          urlset(
            results.map((r) => ({
              loc: `${c.env.APP_URL}/preprint/${r.id}/v${r.v}`,
              lastmod: r.lastmod,
            })),
          ),
        )
      },
      c.req.url,
      [],
    )
  })
  // Any other name here is not a file: 404, not the app's page with a 200.
  .get('/sitemaps/*', (c) => c.text('Not found', 404))

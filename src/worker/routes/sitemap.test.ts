import { describe, expect, it } from 'vitest'

import { SITEMAP_CHUNK, sitemapFiles, sitemapRange, urlset } from './sitemap'

describe('urlset', () => {
  it('lists each URL with its date, escaped', () => {
    const out = urlset([
      { loc: 'https://x.org/preprint/abcde/v2', lastmod: '2026-11-01' },
      { loc: 'https://x.org/search?a=1&b=2' },
    ])
    expect(out).toContain(
      '<url><loc>https://x.org/preprint/abcde/v2</loc><lastmod>2026-11-01</lastmod></url>',
    )
    expect(out).toContain('<url><loc>https://x.org/search?a=1&amp;b=2</loc></url>')
    expect(out.startsWith('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">')).toBe(
      true,
    )
  })
})

describe('sitemap files', () => {
  it('give each preprint a file by its running number, for good', () => {
    expect(sitemapRange(1)).toEqual({ after: 0, upTo: SITEMAP_CHUNK })
    expect(sitemapRange(2)).toEqual({ after: SITEMAP_CHUNK, upTo: 2 * SITEMAP_CHUNK })
  })

  it('number as many as the catalog reaches, and one for an empty catalog', () => {
    expect(sitemapFiles(0)).toBe(1)
    expect(sitemapFiles(SITEMAP_CHUNK)).toBe(1)
    expect(sitemapFiles(SITEMAP_CHUNK + 1)).toBe(2)
  })
})

import { describe, expect, it } from 'vitest'

import { urlset } from './sitemap'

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

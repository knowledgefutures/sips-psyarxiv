import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'

import type { AppEnv } from './env'
import { robots, robotsHeader, robotsTxt } from './robots'

const PROD = { APP_URL: 'https://www.psyarxiv.org', INDEXING: 'on' }
const STAGING = { APP_URL: 'https://staging.psyarxiv.org', INDEXING: 'off' }

function app(env: Record<string, string>) {
  const a = new Hono<AppEnv>()
  a.use('*', robotsHeader)
  a.route('/', robots)
  a.get('*', (c) => c.text('ok'))
  return (url: string) => a.request(url, {}, env)
}

describe('robots.txt', () => {
  it('shuts everything out where the site is not indexed', () => {
    expect(robotsTxt(STAGING, 'https://staging.psyarxiv.org/robots.txt')).toBe(
      'User-agent: *\nDisallow: /\n',
    )
    expect(robotsTxt(PROD, 'https://sips-psyarxiv.kfutures.org/robots.txt')).toBe(
      'User-agent: *\nDisallow: /\n',
    )
  })

  it('lets crawlers render pages from the public API but not take exports or dumps', () => {
    const txt = robotsTxt(PROD, 'https://www.psyarxiv.org/robots.txt')
    expect(txt).toContain('Disallow: /api/\nAllow: /api/v1/\n')
    expect(txt).toContain('Disallow: /api/v1/*format=')
    expect(txt).toContain('Disallow: /api/v1/dumps/')
    expect(txt).toContain('Disallow: /staff')
    expect(txt).toContain('Disallow: /submit/')
    expect(txt).not.toMatch(/Disallow: \/submit\n/)
    expect(txt).toContain('Sitemap: https://www.psyarxiv.org/sitemap.xml')
  })
})

describe('X-Robots-Tag', () => {
  it('is noindex, nofollow on every response where the site is not indexed', async () => {
    const fetch = app(STAGING)
    for (const path of ['/', '/preprint/abcde/v1', '/api/v1/preprints', '/files/x/y.pdf']) {
      const res = await fetch(`https://staging.psyarxiv.org${path}`)
      expect(res.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
    }
  })

  it('leaves pages and files indexable on the indexed host, but not the API or private areas', async () => {
    const fetch = app(PROD)
    const tag = async (p: string) =>
      (await fetch(`https://www.psyarxiv.org${p}`)).headers.get('X-Robots-Tag')
    expect(await tag('/')).toBeNull()
    expect(await tag('/preprint/abcde/v1')).toBeNull()
    expect(await tag('/files/x/y.pdf')).toBeNull()
    expect(await tag('/submit')).toBeNull()
    expect(await tag('/api/v1/preprints')).toBe('noindex')
    expect(await tag('/staff/submissions')).toBe('noindex, nofollow')
    expect(await tag('/submit/abc')).toBe('noindex, nofollow')
    expect(await tag('/my')).toBe('noindex, nofollow')
    expect(await tag('/mystery')).toBeNull()
  })
})

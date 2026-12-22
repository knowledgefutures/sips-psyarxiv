import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'

import type { AppEnv } from './env'
import { canonicalRedirect, isStaging, onCanonicalHost, readOnlyGuard } from './hosting'
import { inBootstrapAccounts } from './middleware'
import { robots } from './robots'

function app(env: Record<string, string>) {
  const a = new Hono<AppEnv>()
  a.use('*', canonicalRedirect)
  a.use('/api/*', readOnlyGuard)
  a.get('/preprint/:id', (c) => c.text('page'))
  a.get('/search', (c) => c.text('spa'))
  a.post('/api/usage', (c) => c.body(null, 204))
  a.post('/api/submissions', (c) => c.json({ ok: true }))
  a.post('/api/admin/search-index', (c) => c.json({ ok: true }))
  a.post('/api/admin/dumps/:year', (c) => c.json({ ok: true }))
  a.post('/api/admin/people', (c) => c.json({ ok: true }))
  a.get('/api/v1/preprints', (c) => c.json({ ok: true }))
  a.get('/api/health', (c) => c.json({ ok: true }))
  return (url: string, init?: RequestInit) => a.request(url, init, env)
}

const PROD = { APP_URL: 'https://next.psyarxiv.org', READ_ONLY: '0' }

describe('canonical host', () => {
  it('moves pages on the console hostname to APP_URL, keeping path and query', async () => {
    const res = await app(PROD)('https://sips-psyarxiv.kfutures.org/preprint/abcde?x=1')
    expect(res.status).toBe(301)
    expect(res.headers.get('location')).toBe('https://next.psyarxiv.org/preprint/abcde?x=1')
  })

  it('moves every page and the start of sign-in, so a session begins on APP_URL', async () => {
    const fetch = app(PROD)
    const search = await fetch('https://sips-psyarxiv.kfutures.org/search?q=x')
    expect(search.headers.get('location')).toBe('https://next.psyarxiv.org/search?q=x')
    const login = await fetch('https://sips-psyarxiv.kfutures.org/auth/login?return_to=/my')
    expect(login.status).toBe(301)
  })

  it('moves the public API, files and share images too, where the rate limits are', async () => {
    const fetch = app(PROD)
    const api = await fetch('https://sips-psyarxiv.kfutures.org/api/v1/preprints?q=x')
    expect(api.status).toBe(308)
    expect(api.headers.get('location')).toBe('https://next.psyarxiv.org/api/v1/preprints?q=x')
    // A script on another site may follow it.
    expect(api.headers.get('access-control-allow-origin')).toBe('*')
    expect((await fetch('https://sips-psyarxiv.kfutures.org/files/abc/x.pdf')).status).toBe(308)
    expect((await fetch('https://sips-psyarxiv.kfutures.org/og/abcde/x.png')).status).toBe(308)
    const pdf = await fetch('https://sips-psyarxiv.kfutures.org/preprint/abcde/v2.pdf')
    expect(pdf.status).toBe(308)
    expect(pdf.headers.get('access-control-allow-origin')).toBe('*')
  })

  it('leaves APP_URL, localhost, the rest of the API, sign-in callbacks and robots alone', async () => {
    const fetch = app(PROD)
    expect((await fetch('https://next.psyarxiv.org/preprint/abcde')).status).toBe(200)
    expect((await fetch('http://localhost:4770/preprint/abcde')).status).toBe(200)
    expect((await fetch('https://next.psyarxiv.org/api/v1/preprints')).status).toBe(200)
    expect((await fetch('https://sips-psyarxiv.kfutures.org/api/health')).status).toBe(200)
    expect((await fetch('https://sips-psyarxiv.kfutures.org/auth/callback')).status).toBe(404)
    expect((await fetch('https://sips-psyarxiv.kfutures.org/robots.txt')).status).toBe(404)
  })

  it('knows its host', () => {
    expect(onCanonicalHost(PROD, 'https://next.psyarxiv.org/')).toBe(true)
    expect(onCanonicalHost(PROD, 'https://kf-sips-psyarxiv.example.workers.dev/')).toBe(false)
  })

  it('shuts search engines out of every other host, even with indexing on', async () => {
    const env = { ...PROD, INDEXING: 'on' }
    const other = await robots.request('https://sips-psyarxiv.kfutures.org/robots.txt', {}, env)
    expect(await other.text()).toBe('User-agent: *\nDisallow: /\n')
    const own = await robots.request('https://next.psyarxiv.org/robots.txt', {}, env)
    expect(await own.text()).toMatch(/^User-agent: \*\nAllow: \//)
  })
})

describe('isStaging', () => {
  it('is a staging. or staging- host only', () => {
    expect(isStaging({ APP_URL: 'https://staging.psyarxiv.org' })).toBe(true)
    expect(isStaging({ APP_URL: 'https://staging-sips-psyarxiv.kfutures.org' })).toBe(true)
    expect(isStaging({ APP_URL: 'https://stagingarea.psyarxiv.org' })).toBe(false)
    expect(isStaging({ APP_URL: 'https://next.psyarxiv.org' })).toBe(false)
    expect(isStaging({ APP_URL: 'http://localhost:4770' })).toBe(false)
    expect(isStaging({ APP_URL: '' })).toBe(false)
  })
})

describe('read-only', () => {
  const fetch = app({ ...PROD, READ_ONLY: '1' })

  it('refuses writes through the API with 503 and Retry-After', async () => {
    const res = await fetch('https://next.psyarxiv.org/api/submissions', { method: 'POST' })
    expect(res.status).toBe(503)
    expect(res.headers.get('retry-after')).toBe('900')
    expect(((await res.json()) as { error: string }).error).toMatch(/read-only/)
  })

  it('keeps reading, and drops view reports quietly', async () => {
    expect((await fetch('https://next.psyarxiv.org/api/v1/preprints')).status).toBe(200)
    const view = await fetch('https://next.psyarxiv.org/api/usage', { method: 'POST' })
    expect(view.status).toBe(204)
  })

  it('lets the search index and dump rebuilds through, and no other admin write', async () => {
    const post = (path: string) => fetch(`https://next.psyarxiv.org${path}`, { method: 'POST' })
    expect((await post('/api/admin/search-index?from=0')).status).toBe(200)
    expect((await post('/api/admin/dumps/2024')).status).toBe(200)
    expect((await post('/api/admin/people')).status).toBe(503)
  })

  it('does nothing when off', async () => {
    const res = await app(PROD)('https://next.psyarxiv.org/api/submissions', { method: 'POST' })
    expect(res.status).toBe(200)
  })
})

describe('inBootstrapAccounts', () => {
  const claim = (...slugs: string[]) => ({
    'https://knowledgefutures.org/orgs': slugs.map((slug) => ({ id: slug, slug, name: slug })),
  })
  const env = (accounts: string) => ({ BOOTSTRAP_ADMIN_ACCOUNTS: accounts }) as never

  it('promotes members of a listed KF account', () => {
    expect(inBootstrapAccounts(env('kf'), claim('sips', 'kf'))).toBe(true)
    expect(inBootstrapAccounts(env(' KF , other'), claim('kf'))).toBe(true)
  })

  it('promotes nobody else, and nobody when the list is empty', () => {
    expect(inBootstrapAccounts(env('kf'), claim('sips'))).toBe(false)
    expect(inBootstrapAccounts(env(''), claim('kf'))).toBe(false)
    expect(inBootstrapAccounts(env('kf'), {})).toBe(false)
    expect(inBootstrapAccounts(env('kf'), { 'https://knowledgefutures.org/orgs': 'kf' })).toBe(
      false,
    )
  })
})

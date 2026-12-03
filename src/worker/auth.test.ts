import { Hono } from 'hono'
import { setSignedCookie } from 'hono/cookie'
import { describe, expect, it } from 'vitest'

import {
  keepSession,
  namePart,
  readSessionPayload,
  renewedSessionPayload,
  safeReturnTo,
  sessionPayload,
} from './auth'
import type { AppEnv } from './env'

describe('namePart', () => {
  it('keeps a stored part, trimmed', () => {
    expect(namePart('  van der Berg ')).toBe('van der Berg')
  })
  it('is null for a part KF Auth did not send', () => {
    for (const v of [undefined, null, '', '   ', 42]) expect(namePart(v)).toBeNull()
  })
})

describe('safeReturnTo', () => {
  it('keeps a path on this site, with its query and fragment', () => {
    expect(safeReturnTo('/submit/abc?step=2#files')).toBe('/submit/abc?step=2#files')
  })

  it('sends anything that could leave the site home', () => {
    for (const raw of [
      undefined,
      '',
      'https://evil.example/',
      '//evil.example',
      '/\\evil.example',
      '/\t/evil.example',
      '/\n/evil.example',
      // Dot segments resolve away, leaving `//evil.example`.
      '/.//evil.example',
      '/%2e//evil.example',
      '/a/..//evil.example',
    ]) {
      expect(safeReturnTo(raw)).toBe('/')
    }
  })
})

describe('the session payload', () => {
  const user = { sub: 'kf-x', email: 'x@example.org', name: 'X', emailVerified: true }
  const day = 86_400_000
  const t0 = Date.UTC(2026, 11, 20)

  it('reads back the identity it was made from', () => {
    expect(readSessionPayload(sessionPayload(user, t0), t0 + day)).toMatchObject(user)
  })

  it('lasts 30 days without use, and stops counting then however long the cookie is kept', () => {
    expect(readSessionPayload(sessionPayload(user, t0), t0 + 29 * day)).toMatchObject(user)
    expect(readSessionPayload(sessionPayload(user, t0), t0 + 31 * day)).toBeNull()
  })

  it('is renewed by use once a day, for another 30 days from then', () => {
    const first = sessionPayload(user, t0)
    // The same day: nothing to set.
    expect(renewedSessionPayload(first, t0 + day / 2)).toBeNull()
    const later = t0 + 20 * day
    const renewed = renewedSessionPayload(first, later)!
    expect(readSessionPayload(renewed, later + 29 * day)).toEqual(user)
    expect(readSessionPayload(renewed, later + 31 * day)).toBeNull()
    // The renewed payload holds one expiry, the new one, not the old one carried along.
    expect(JSON.parse(renewed)).toEqual({ v: 2, exp: later + 30 * day, ...user })
  })

  it('renews a week-long session from before, and one with no expiry, on first use', () => {
    const weekLong = JSON.stringify({ v: 2, exp: t0 + 7 * day, ...user })
    expect(readSessionPayload(renewedSessionPayload(weekLong, t0)!, t0 + 29 * day)).toEqual(user)
    const noExpiry = JSON.stringify({ v: 2, ...user })
    const at = Date.UTC(2026, 11, 4)
    expect(readSessionPayload(renewedSessionPayload(noExpiry, at)!, at + 29 * day)).toEqual(user)
  })

  it('does not renew what has expired or cannot be read', () => {
    expect(renewedSessionPayload(sessionPayload(user, t0), t0 + 31 * day)).toBeNull()
    expect(renewedSessionPayload(JSON.stringify({ v: 1, ...user }), t0)).toBeNull()
    expect(renewedSessionPayload('not json', t0)).toBeNull()
  })

  it('takes a cookie from before sessions carried an expiry only for a week after', () => {
    const old = JSON.stringify({ v: 2, ...user })
    expect(readSessionPayload(old, Date.UTC(2026, 11, 4))).toMatchObject(user)
    expect(readSessionPayload(old, Date.UTC(2026, 11, 12))).toBeNull()
  })

  it('refuses another version and anything unreadable', () => {
    expect(readSessionPayload(JSON.stringify({ v: 1, ...user }), t0)).toBeNull()
    expect(readSessionPayload('not json', t0)).toBeNull()
  })
})

describe('keepSession', () => {
  const SECRET = 'test-secret'
  const env = { SESSION_SECRET: SECRET, APP_URL: 'https://psyarxiv.example' }
  const user = { sub: 'kf-x', email: 'x@example.org', name: 'X', emailVerified: true }
  const day = 86_400_000

  /** An app where `loadUser` found this account, or none; `/sign` signs a session to send. */
  function app(account: { status: string } | null) {
    const a = new Hono<AppEnv>()
    a.get('/sign', async (c) => {
      await setSignedCookie(c, 'px_session', c.req.query('payload')!, SECRET)
      return c.body(null, 204)
    })
    a.use('/api/*', async (c, next) => {
      if (account) c.set('user', account as never)
      await next()
    })
    a.use('/api/*', keepSession)
    a.get('/api/me', (c) => c.json({ ok: true }))
    a.get('/api/missing', (c) => c.json({ error: 'Not found' }, 404))
    return a
  }

  async function cookieFor(payload: string): Promise<string> {
    const res = await app(null).request(`/sign?payload=${encodeURIComponent(payload)}`, {}, env)
    return res.headers.get('set-cookie')!.split(';')[0]!
  }

  async function renewal(account: { status: string } | null, path: string, payload: string) {
    const headers = { Cookie: await cookieFor(payload) }
    return (await app(account).request(path, { headers }, env)).headers.get('set-cookie')
  }

  const active = { status: 'active' }
  const twoDaysOld = () => sessionPayload(user, Date.now() - 2 * day)

  it('sets a session used after a day again, for 30 days', async () => {
    const set = (await renewal(active, '/api/me', twoDaysOld()))!
    expect(set).toMatch(/^px_session=/)
    expect(set).toContain('Max-Age=2592000')
    expect(set).toContain('HttpOnly')
    expect(set).toContain('Secure')
  })

  it('leaves a session set today alone', async () => {
    expect(await renewal(active, '/api/me', sessionPayload(user))).toBeNull()
  })

  it('does not renew for a blocked account, a failed request, or no account', async () => {
    expect(await renewal({ status: 'blocked' }, '/api/me', twoDaysOld())).toBeNull()
    expect(await renewal(active, '/api/missing', twoDaysOld())).toBeNull()
    expect(await renewal(null, '/api/me', twoDaysOld())).toBeNull()
  })
})

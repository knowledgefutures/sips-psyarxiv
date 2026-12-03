import { describe, expect, it } from 'vitest'

import { namePart, readSessionPayload, safeReturnTo, sessionPayload } from './auth'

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

  it('stops counting after a week, however long the cookie is kept', () => {
    expect(readSessionPayload(sessionPayload(user, t0), t0 + 8 * day)).toBeNull()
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

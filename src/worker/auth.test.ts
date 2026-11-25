import { describe, expect, it } from 'vitest'

import { namePart, safeReturnTo } from './auth'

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
    ]) {
      expect(safeReturnTo(raw)).toBe('/')
    }
  })
})

import { describe, expect, it } from 'vitest'

import { safeReturnTo } from './auth'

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

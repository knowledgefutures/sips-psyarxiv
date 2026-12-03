import { describe, expect, it } from 'vitest'

import { ccLicense, languageDisplay } from './record-display'

describe('ccLicense', () => {
  it('reads the marks and the deed from the short name', () => {
    expect(ccLicense('CC BY 4.0')).toEqual({
      marks: ['cc', 'by'],
      deed: 'https://creativecommons.org/licenses/by/4.0/',
    })
    expect(ccLicense('CC0 1.0')).toEqual({
      marks: ['zero'],
      deed: 'https://creativecommons.org/publicdomain/zero/1.0/',
    })
    expect(ccLicense('CC BY-NC-SA 4.0')).toEqual({
      marks: ['cc', 'by', 'nc', 'sa'],
      deed: 'https://creativecommons.org/licenses/by-nc-sa/4.0/',
    })
  })

  it('anything else is not a CC license', () => {
    expect(ccLicense('No license')).toBeNull()
    expect(ccLicense('MIT')).toBeNull()
    expect(ccLicense(null)).toBeNull()
  })
})

describe('languageDisplay', () => {
  it('a language code reads as its English name', () => {
    expect(languageDisplay('en')).toBe('English')
    expect(languageDisplay('de')).toBe('German')
  })

  it('anything else as it is', () => {
    expect(languageDisplay('zz')).toBe('zz')
    expect(languageDisplay('not a code')).toBe('not a code')
  })
})

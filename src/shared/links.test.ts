import { describe, expect, it } from 'vitest'

import { isStableLink } from './links'

describe('isStableLink', () => {
  it('accepts DOIs and repositories', () => {
    for (const l of [
      'https://doi.org/10.17605/OSF.IO/ABCDE',
      'https://osf.io/abcde/',
      'https://www.osf.io/abcde',
      'https://zenodo.org/records/123',
      'https://springernature.figshare.com/articles/1',
      'https://aspredicted.org/blind.php?x=abc',
      'https://journals.sagepub.com/doi/10.1177/0956797620000000',
    ])
      expect(isStableLink(l), l).toBe(true)
  })

  it('flags other pages', () => {
    for (const l of [
      'https://www.google.com',
      'https://github.com/lab/analysis',
      'https://drive.google.com/drive/folders/abc',
      'not a link',
    ])
      expect(isStableLink(l), l).toBe(false)
  })
})

import { describe, expect, it } from 'vitest'

import { cleanKeywords, splitKeywords } from './keywords'

describe('keywords', () => {
  it('trims, collapses spaces and drops repeats ignoring case, keeping the first', () => {
    expect(cleanKeywords([' Working  memory ', '', 'working memory', 'Attention'])).toEqual([
      'Working memory',
      'Attention',
    ])
  })

  it('splits on commas and semicolons', () => {
    expect(splitKeywords('memory, attention; recall,,')).toEqual(['memory', 'attention', 'recall'])
  })
})

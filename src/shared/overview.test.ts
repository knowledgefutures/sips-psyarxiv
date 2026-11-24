import { describe, expect, it } from 'vitest'

import { preprintIdIn } from '~/worker/moderation/preprints'

import { weightedMedian } from './overview'

describe('weightedMedian', () => {
  it('is null with nothing to weigh', () => {
    expect(weightedMedian([])).toBeNull()
    expect(weightedMedian([{ value: 5, weight: 0 }])).toBeNull()
  })

  it('counts each value by its weight', () => {
    // OSF's median of 30 h for 9 decisions outweighs one decision here at 2 h.
    expect(
      weightedMedian([
        { value: 2, weight: 1 },
        { value: 30, weight: 9 },
      ]),
    ).toBe(30)
    expect(
      weightedMedian([
        { value: 1, weight: 1 },
        { value: 2, weight: 1 },
        { value: 3, weight: 1 },
      ]),
    ).toBe(2)
  })
})

describe('preprintIdIn', () => {
  it('finds an ID typed alone, in a DOI, or in an OSF link', () => {
    expect(preprintIdIn('C42QT')).toBe('c42qt')
    expect(preprintIdIn('10.31234/osf.io/c42qt_v2')).toBe('c42qt')
    expect(preprintIdIn('https://osf.io/preprints/psyarxiv/c42qt/')).toBe('c42qt')
  })

  it('leaves words and titles alone', () => {
    expect(preprintIdIn('memory')).toBeNull()
    expect(preprintIdIn('working memory')).toBeNull()
  })
})

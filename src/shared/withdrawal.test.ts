import { describe, expect, it } from 'vitest'

import { displayTitle } from './withdrawal'

describe('displayTitle', () => {
  it('prefixes withdrawn titles once', () => {
    expect(displayTitle('Memory and sleep', 'withdrawn')).toBe('Withdrawn: Memory and sleep')
    expect(displayTitle('WITHDRAWN', 'withdrawn')).toBe('WITHDRAWN')
    expect(displayTitle('Withdrawn: Memory', 'withdrawn')).toBe('Withdrawn: Memory')
  })

  it('leaves other states alone', () => {
    expect(displayTitle('Memory and sleep', 'published')).toBe('Memory and sleep')
    expect(displayTitle('Memory and sleep', 'removed')).toBe('Memory and sleep')
  })
})

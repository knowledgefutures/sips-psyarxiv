import { describe, expect, it } from 'vitest'

import { scopeQuery } from './searchQuery'

describe('scopeQuery', () => {
  it('leaves all-field queries alone', () => {
    expect(scopeQuery('working memory', 'all')).toBe('working memory')
  })
  it('prefixes each term, keeping operators, phrases and negation', () => {
    expect(scopeQuery('"working memory" OR attention -child*', 'title')).toBe(
      'title:"working memory" OR title:attention -title:child*',
    )
  })
  it('keeps groups and explicit fields', () => {
    expect(scopeQuery('(anxiety OR worry) au:smith', 'abstract')).toBe(
      '(abstract:anxiety OR abstract:worry) au:smith',
    )
  })
})

import { describe, expect, it } from 'vitest'

import { lastPage, MAX_PAGED_RESULTS, pastPagingLimit } from './paging'

describe('paging limit', () => {
  it('stops the last page at the limit', () => {
    expect(MAX_PAGED_RESULTS).toBe(10_000)
    expect(lastPage(57_000, 20)).toBe(500)
    expect(lastPage(57_000, 100)).toBe(100)
    expect(lastPage(57_000, 30)).toBe(334)
    expect(lastPage(95, 20)).toBe(5)
    expect(lastPage(0, 20)).toBe(1)
    expect(lastPage(57_000, 0)).toBe(1)
  })

  it('refuses a page that starts past it, and only that', () => {
    expect(pastPagingLimit(500, 20)).toBe(false)
    expect(pastPagingLimit(501, 20)).toBe(true)
    expect(pastPagingLimit(334, 30)).toBe(false)
    expect(pastPagingLimit(335, 30)).toBe(true)
    expect(pastPagingLimit(11, 1000)).toBe(true)
    expect(pastPagingLimit(10, 1000)).toBe(false)
    expect(pastPagingLimit(100_000, 0)).toBe(false)
  })

  it('agrees with itself: the last page is never past the limit', () => {
    for (const perPage of [1, 7, 20, 30, 100, 1000]) {
      expect(pastPagingLimit(lastPage(1e6, perPage), perPage)).toBe(false)
      expect(pastPagingLimit(lastPage(1e6, perPage) + 1, perPage)).toBe(true)
    }
  })
})

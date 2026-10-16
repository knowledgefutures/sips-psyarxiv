import { describe, expect, it } from 'vitest'

import { chunk, D1_MAX_BOUND_PARAMS, inChunks, rowChunks } from './d1'

describe('chunk', () => {
  it('splits evenly and keeps the remainder', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
  })

  it('yields nothing for an empty list rather than one empty chunk', () => {
    expect(chunk([], 10)).toEqual([])
  })

  it('refuses a nonsense size instead of looping forever', () => {
    expect(() => chunk([1], 0)).toThrow()
  })
})

describe('inChunks', () => {
  it('stays under the cap with headroom for the rest of the WHERE clause', () => {
    const ids = Array.from({ length: 824 }, (_, i) => i)
    const chunks = inChunks(ids)
    expect(chunks.flat()).toEqual(ids)
    for (const c of chunks) expect(c.length).toBeLessThan(D1_MAX_BOUND_PARAMS)
  })

  it('leaves a list that already fits in one piece', () => {
    expect(inChunks([1, 2, 3])).toEqual([[1, 2, 3]])
  })
})

describe('rowChunks', () => {
  it('keeps rows × columns under the cap', () => {
    const rows = Array.from({ length: 60 }, (_, i) => i)
    for (const columns of [1, 7, 8, 12, 33]) {
      for (const c of rowChunks(rows, columns)) {
        expect(c.length * columns).toBeLessThanOrEqual(D1_MAX_BOUND_PARAMS)
      }
      expect(rowChunks(rows, columns).flat()).toEqual(rows)
    }
  })

  it('still emits a row wider than the cap, so it fails loudly rather than hanging', () => {
    expect(rowChunks([1, 2], 500)).toEqual([[1], [2]])
  })
})

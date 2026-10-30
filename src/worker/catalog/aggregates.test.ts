import { describe, expect, it } from 'vitest'

import { dueKeys } from './aggregates'

const at = (s: string) => new Date(s.replace(' ', 'T') + 'Z').getTime()

describe('dueKeys', () => {
  const keys = ['stats', 'facets'] as const

  it('computes what has never been computed', () => {
    expect(dueKeys(new Map(), at('2026-10-29 12:00:00'), keys)).toEqual(['stats', 'facets'])
  })

  it('leaves fresh values alone', () => {
    const rows = new Map([
      ['stats', '2026-10-29 12:00:00'],
      ['facets', '2026-10-29 12:00:00'],
      ['changed', '2026-10-29 11:00:00'],
    ])
    expect(dueKeys(rows, at('2026-10-29 12:05:00'), keys)).toEqual([])
  })

  it('recomputes after a change, including one in the same second', () => {
    const rows = new Map([
      ['stats', '2026-10-29 12:00:00'],
      ['facets', '2026-10-29 12:00:05'],
      ['changed', '2026-10-29 12:00:05'],
    ])
    expect(dueKeys(rows, at('2026-10-29 12:01:00'), keys)).toEqual(['stats', 'facets'])
  })

  it('recomputes after 15 minutes without a change', () => {
    const rows = new Map([
      ['stats', '2026-10-29 12:00:00'],
      ['facets', '2026-10-29 12:10:00'],
    ])
    expect(dueKeys(rows, at('2026-10-29 12:16:00'), keys)).toEqual(['stats'])
  })
})

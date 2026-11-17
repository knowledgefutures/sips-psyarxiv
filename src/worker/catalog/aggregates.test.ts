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
      ['stats', '2026-10-29 10:00:00'],
      ['facets', '2026-10-29 10:00:05'],
      ['changed', '2026-10-29 10:00:05'],
    ])
    expect(dueKeys(rows, at('2026-10-29 12:01:00'), keys)).toEqual(['stats', 'facets'])
  })

  it('waits until an hour after the last recount to act on a change', () => {
    const rows = new Map([
      ['stats', '2026-10-29 12:00:00'],
      ['changed', '2026-10-29 12:10:00'],
    ])
    const one = ['stats'] as const
    expect(dueKeys(rows, at('2026-10-29 12:59:00'), one)).toEqual([])
    expect(dueKeys(rows, at('2026-10-29 13:00:00'), one)).toEqual(['stats'])
  })

  it('acts on a change at once after a quiet hour', () => {
    const rows = new Map([
      ['stats', '2026-10-29 09:00:00'],
      ['changed', '2026-10-29 12:00:00'],
    ])
    expect(dueKeys(rows, at('2026-10-29 12:01:00'), ['stats'] as const)).toEqual(['stats'])
  })

  it('leaves catalog counts alone for a day without a change', () => {
    const rows = new Map([
      ['stats', '2026-10-29 12:00:00'],
      ['facets', '2026-10-29 18:00:00'],
    ])
    expect(dueKeys(rows, at('2026-10-30 11:59:00'), keys)).toEqual([])
    expect(dueKeys(rows, at('2026-10-30 12:01:00'), keys)).toEqual(['stats'])
  })

  it('recomputes usage hourly', () => {
    const rows = new Map([
      ['stats', '2026-10-29 12:00:00'],
      ['usage', '2026-10-29 12:00:00'],
    ])
    const both = ['stats', 'usage'] as const
    expect(dueKeys(rows, at('2026-10-29 12:59:00'), both)).toEqual([])
    expect(dueKeys(rows, at('2026-10-29 13:01:00'), both)).toEqual(['usage'])
  })
})

import { describe, expect, it } from 'vitest'

import { AGGREGATE_KEYS, type AggregateKey, dueKeys, refreshAggregates } from './aggregates'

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

describe('refreshAggregates', () => {
  /** A database whose catalog_aggregates holds `rows`; records what is stored. */
  function fakeDb(rows: { key: string; at: string }[]) {
    const stored: string[] = []
    const db = {
      prepare: (sql: string) => ({
        all: async () => ({ results: rows }),
        bind: (key: string) => ({
          run: async () => {
            if (sql.startsWith('INSERT')) stored.push(key)
          },
        }),
      }),
    } as unknown as D1Database
    return { db, stored }
  }

  /** A computation per key that records which ran. */
  function computations() {
    const computed: AggregateKey[] = []
    const compute = {} as Record<AggregateKey, () => Promise<unknown>>
    for (const k of AGGREGATE_KEYS) {
      compute[k] = async () => {
        computed.push(k)
        return {}
      }
    }
    return { compute, computed }
  }

  it('recomputes one due value a run, in order', async () => {
    const { db, stored } = fakeDb([])
    const { compute, computed } = computations()
    expect(await refreshAggregates(db, compute)).toEqual(['stats'])
    expect(computed).toEqual(['stats'])
    expect(stored).toEqual(['stats'])
  })

  it('does nothing when nothing is due', async () => {
    const fresh = new Date().toISOString().slice(0, 19).replace('T', ' ')
    const { db, stored } = fakeDb(AGGREGATE_KEYS.map((key) => ({ key, at: fresh })))
    const { compute, computed } = computations()
    expect(await refreshAggregates(db, compute)).toEqual([])
    expect(computed).toEqual([])
    expect(stored).toEqual([])
  })
})

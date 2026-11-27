import type { Context } from 'hono'
import { describe, expect, it } from 'vitest'

import type { AppEnv } from '../env'
import { SEARCH_PARAMS, searchParams } from './v1'

describe('per_page', () => {
  const parse = (perPage: string | undefined) =>
    searchParams({
      req: {
        query: (k: string) => (k === 'per_page' ? perPage : undefined),
        queries: () => undefined,
      },
    } as unknown as Context<AppEnv>).perPage

  it('takes 0 for the total and facets alone, and caps or defaults the rest', () => {
    expect(parse('0')).toBe(0)
    expect(parse(undefined)).toBe(20)
    expect(parse('50')).toBe(50)
    expect(parse('500')).toBe(100)
    expect(parse('abc')).toBe(20)
    expect(parse('-3')).toBe(20)
  })
})

describe('SEARCH_PARAMS', () => {
  it('lists every parameter searchParams reads, so each is in the cache key', () => {
    const read = new Set<string>()
    const c = {
      req: {
        query: (k: string) => {
          read.add(k)
          return undefined
        },
        queries: (k: string) => {
          read.add(k)
          return undefined
        },
      },
    } as unknown as Context<AppEnv>
    searchParams(c)
    expect(read.size).toBeGreaterThan(10)
    for (const k of read) expect(SEARCH_PARAMS).toContain(k)
  })
})

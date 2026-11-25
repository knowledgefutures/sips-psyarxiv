import type { Context } from 'hono'
import { describe, expect, it } from 'vitest'

import type { AppEnv } from '../env'
import { SEARCH_PARAMS, searchParams } from './v1'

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

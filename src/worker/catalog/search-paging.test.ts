// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest'

import { createTestD1 } from '../../test/d1-sqlite'
import type { WorkerEnv } from '../env'
import { search } from './search'

let env: WorkerEnv

/**
 * 260 published preprints that all match `memory` (with scores spread by how often it appears),
 * plus withdrawn ones that must never show: enough for deep pages to take the two-step list.
 */
beforeAll(() => {
  const { d1, sqlite } = createTestD1()
  const ins = sqlite.prepare(
    `INSERT INTO preprints (id, seq, title, abstract, state, first_posted_at, version_posted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  )
  const fts = sqlite.prepare('INSERT INTO preprints_fts (rowid, title, abstract) VALUES (?, ?, ?)')
  for (let i = 1; i <= 300; i++) {
    const state = i % 7 === 0 ? 'withdrawn' : 'published'
    const title = `Study ${i} of memory`
    const abstract = `${'memory '.repeat((i % 5) + 1)}and attention, part ${i}.`
    // Repeated days, so the date sorts have ties for the seq to settle.
    const day = `2025-${String((i % 12) + 1).padStart(2, '0')}-${String((i % 28) + 1).padStart(2, '0')} 10:00:00`
    ins.run(`p${String(i).padStart(4, '0')}`, i, title, abstract, state, day, day)
    fts.run(i, title, abstract)
  }
  env = { DB: d1 } as unknown as WorkerEnv
})

async function ids(p: Parameters<typeof search>[1]) {
  return (await search(env, p)).results.map((r) => r.id)
}

describe('paging a full-text search', () => {
  for (const sort of ['relevance', 'newest', 'oldest', 'title'] as const) {
    it(`gives the same order page by page as all at once (${sort})`, async () => {
      const all = await ids({ q: 'memory', sort, perPage: 300 })
      expect(all).toHaveLength(258)
      const paged = [
        ...(await ids({ q: 'memory', sort, perPage: 100, page: 1 })),
        ...(await ids({ q: 'memory', sort, perPage: 100, page: 2 })),
        ...(await ids({ q: 'memory', sort, perPage: 100, page: 3 })),
      ]
      expect(paged).toEqual(all)
    })
  }

  it('keeps the snippet on a deep page', async () => {
    const r = await search(env, { q: 'attention', perPage: 20, page: 8 })
    expect(r.results).toHaveLength(20)
    expect(r.results.every((x) => x.snippet?.includes('attention'))).toBe(true)
  })

  it('sorts newest first by version date, then the latest seq', async () => {
    const r = await search(env, { q: 'memory', sort: 'newest', perPage: 3 })
    const dates = r.results.map((x) => x.versionPostedAt)
    expect([...dates].sort().reverse()).toEqual(dates)
  })
})

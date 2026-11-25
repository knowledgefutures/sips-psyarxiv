// @vitest-environment node
import type { DatabaseSync } from 'node:sqlite'

import { beforeEach, describe, expect, it } from 'vitest'

import { createTestD1 } from '../../test/d1-sqlite'
import type { WorkerEnv } from '../env'
import { build, catalogFacets, search, subjectFacets } from './search'

let db: D1Database
let sqlite: DatabaseSync
const env = () => ({ DB: db }) as unknown as WorkerEnv

/**
 * Six preprints: four published (2020 CC BY with data; 2020 CC0 with data and a preregistration;
 * 2021 under a license the catalog no longer lists; one with no date, license or statements),
 * one withdrawn and one removed. Ada wrote three of them, and is listed twice on one.
 */
beforeEach(() => {
  ;({ d1: db, sqlite } = createTestD1())
  sqlite.exec(`
    INSERT OR REPLACE INTO licenses (id, name, short_name) VALUES ('by', 'CC BY 4.0', 'CC BY'), ('cc0', 'CC0 1.0', 'CC0');
    INSERT INTO subjects (id, name, parent_id, depth, position) VALUES ('s-cog', 'Cognition', NULL, 0, 0), ('s-mem', 'Memory', 's-cog', 1, 0), ('s-soc', 'Social', NULL, 0, 1);
    INSERT INTO people (id, name, orcid) VALUES ('osf:ada01', 'Ada Lovelace', '0000-0002-1825-0097'), ('p-bob', 'Bob Byron', NULL);
    INSERT INTO preprints (id, seq, title, abstract, state, first_posted_at, version_posted_at, license_id, data_status, prereg_status)
      VALUES ('aaaaa', 1, 'Memory span', 'About memory.', 'published', '2020-03-01 10:00:00', '2020-03-01 10:00:00', 'by', 'available', 'no'),
             ('bbbbb', 2, 'memory span', 'More memory.', 'published', '2020-09-01 10:00:00', '2022-01-01 10:00:00', 'cc0', 'available', 'available'),
             ('ccccc', 3, 'Attitudes', 'About attitudes.', 'published', '2021-05-01 10:00:00', '2021-05-01 10:00:00', 'gone', NULL, 'not_applicable'),
             ('ddddd', 4, 'Undated', NULL, 'published', NULL, NULL, NULL, NULL, NULL),
             ('eeeee', 5, 'Withdrawn', NULL, 'withdrawn', '2020-01-01 10:00:00', '2020-01-01 10:00:00', 'by', 'available', NULL),
             ('fffff', 6, 'Removed', NULL, 'removed', '2020-01-01 10:00:00', '2020-01-01 10:00:00', 'by', 'available', 'available');
    INSERT INTO preprint_authors (preprint_id, person_id, position)
      VALUES ('aaaaa', 'osf:ada01', 0), ('aaaaa', 'p-bob', 1), ('aaaaa', 'osf:ada01', 2),
             ('bbbbb', 'p-bob', 0), ('ccccc', 'osf:ada01', 0), ('eeeee', 'osf:ada01', 0), ('fffff', 'osf:ada01', 0);
    INSERT INTO preprint_subjects (preprint_id, subject_id)
      VALUES ('aaaaa', 's-cog'), ('aaaaa', 's-mem'), ('bbbbb', 's-mem'), ('ccccc', 's-soc'), ('eeeee', 's-cog');
    INSERT INTO preprints_fts (rowid, title, abstract) VALUES (1, 'Memory span', 'About memory.'), (2, 'memory span', 'More memory.'), (3, 'Attitudes', 'About attitudes.');
  `)
})

describe('facets', () => {
  it('counts the matches by year, license and statement in one pass', async () => {
    const r = await search(env(), { subject: ['s-cog'], facets: true })
    // `s-cog` takes `s-mem` under it: aaaaa and bbbbb.
    expect(r.total).toBe(2)
    expect(r.results.map((x) => x.id)).toEqual(['bbbbb', 'aaaaa'])
    expect(r.facets).toEqual({
      years: [{ year: 2020, count: 2 }],
      subjects: [
        { id: 's-mem', name: 'Memory', parentId: 's-cog', count: 2 },
        { id: 's-cog', name: 'Cognition', parentId: null, count: 1 },
      ],
      licenses: [
        { id: 'by', name: 'CC BY', count: 1 },
        { id: 'cc0', name: 'CC0', count: 1 },
      ],
      hasData: 2,
      hasPrereg: 1,
    })
  })

  it('leaves out undated preprints from years, and unlisted or missing licenses', async () => {
    const facets = await catalogFacets(env())
    expect(facets.years).toEqual([
      { year: 2020, count: 2 },
      { year: 2021, count: 1 },
    ])
    expect(facets.licenses.map((l) => [l.id, l.count])).toEqual([
      ['by', 1],
      ['cc0', 1],
    ])
    expect([facets.hasData, facets.hasPrereg]).toEqual([2, 1])
  })

  it('gives the same total with facets as without', async () => {
    for (const p of [
      { q: 'memory' },
      { state: 'all' as const },
      { state: 'withdrawn' as const },
      { hasData: false },
      { author: 'ada01' },
      { yearFrom: 2030 },
    ]) {
      const [plain, faceted] = await Promise.all([
        search(env(), p),
        search(env(), { ...p, facets: true }),
      ])
      expect(faceted.total, JSON.stringify(p)).toBe(plain.total)
      expect(faceted.results, JSON.stringify(p)).toEqual(plain.results)
    }
    expect((await search(env(), { state: 'all', facets: true })).total).toBe(5)
    expect((await search(env(), { yearFrom: 2030, facets: true })).facets).toMatchObject({
      years: [],
      licenses: [],
      hasData: 0,
      hasPrereg: 0,
    })
  })

  it('reads the whole catalog from the stored facets, with its own count', async () => {
    const r = await search(env(), { facets: true })
    expect(r.total).toBe(4)
    expect(r.facets!.years).toEqual([
      { year: 2020, count: 2 },
      { year: 2021, count: 1 },
    ])
  })
})

describe('stored subject facets', () => {
  async function storeSubjectFacets(edit?: (v: Record<string, { total: number }>) => void) {
    const value = await subjectFacets(env(), 1)
    edit?.(value)
    sqlite
      .prepare(
        `INSERT INTO catalog_aggregates (key, value, computed_at) VALUES ('subject_facets', ?, '2026-11-25 00:00:00')`,
      )
      .run(JSON.stringify(value))
  }

  it('holds what a live search of the subject gives', async () => {
    const stored = await subjectFacets(env(), 1)
    expect(Object.keys(stored).sort()).toEqual(['s-cog', 's-mem', 's-soc'])
    for (const id of Object.keys(stored)) {
      const live = await search(env(), { subject: [id], facets: true })
      expect(stored[id]).toEqual({ total: live.total, facets: live.facets })
    }
    // Only subjects with at least `min` published preprints.
    expect(Object.keys(await subjectFacets(env(), 2))).toEqual(['s-mem'])
  })

  it("serves a subject's page from them, with the same list", async () => {
    const live = await search(env(), { subject: ['s-cog'], facets: true, sort: 'oldest' })
    await storeSubjectFacets((v) => (v['s-cog']!.total = 99))
    const r = await search(env(), { subject: ['s-cog'], facets: true, sort: 'oldest' })
    expect(r.total).toBe(99)
    expect(r.facets).toEqual(live.facets)
    expect(r.results).toEqual(live.results)
  })

  it('computes a subject with any other filter, or one not stored, as before', async () => {
    await storeSubjectFacets((v) => {
      for (const k of Object.keys(v)) v[k]!.total = 99
    })
    expect((await search(env(), { subject: ['s-cog'], facets: true, q: 'memory' })).total).toBe(2)
    expect((await search(env(), { subject: ['s-cog'], facets: true, hasData: true })).total).toBe(2)
    expect((await search(env(), { subject: ['s-cog', 's-soc'], facets: true })).total).toBe(3)
    expect((await search(env(), { subject: ['s-cog'], state: 'all', facets: true })).total).toBe(3)
    expect((await search(env(), { subject: ['nope'], facets: true })).total).toBe(0)
    // Without facets the count is live too.
    expect((await search(env(), { subject: ['s-cog'] })).total).toBe(2)
  })
})

describe('the author filter', () => {
  it("lists an author's published preprints once each, newest first", async () => {
    const r = await search(env(), { author: 'ada01' })
    expect(r.total).toBe(2)
    expect(r.results.map((x) => x.id)).toEqual(['ccccc', 'aaaaa'])
    expect(
      (await search(env(), { author: '0000-0002-1825-0097' })).results.map((x) => x.id),
    ).toEqual(['ccccc', 'aaaaa'])
  })

  it('keeps to the state asked for, and never lists a removed preprint', async () => {
    expect(
      (await search(env(), { author: 'ada01', state: 'withdrawn' })).results.map((x) => x.id),
    ).toEqual(['eeeee'])
    const all = await search(env(), { author: 'ada01', state: 'all' })
    expect(all.results.map((x) => x.id).sort()).toEqual(['aaaaa', 'ccccc', 'eeeee'])
    expect(all.total).toBe(3)
  })

  it("starts from the author's preprints, not from every published one", () => {
    const b = build({ author: 'ada01' })
    expect(b.where[0]).toBe('+p.state = ?')
    const plan = sqlite
      .prepare(
        `EXPLAIN QUERY PLAN SELECT p.id FROM ${b.from} WHERE ${b.where.join(' AND ')}
         ORDER BY p.version_posted_at DESC, p.seq DESC LIMIT 20`,
      )
      .all(...(b.binds as string[])) as { detail: string }[]
    expect(plan[0]!.detail).toMatch(/SEARCH p USING INDEX sqlite_autoindex_preprints_1 \(id=\?\)/)
    // Without an author the state index is the right way in.
    expect(build({}).where).toEqual(['p.state = ?'])
  })
})

describe('title order', () => {
  it('settles equal titles by seq', async () => {
    const r = await search(env(), { q: 'memory', sort: 'title' })
    expect(r.results.map((x) => x.id)).toEqual(['aaaaa', 'bbbbb'])
  })
})

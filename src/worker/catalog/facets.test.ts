// @vitest-environment node
import type { DatabaseSync } from 'node:sqlite'

import { beforeEach, describe, expect, it } from 'vitest'

import { createTestD1 } from '../../test/d1-sqlite'
import type { WorkerEnv } from '../env'
import { refreshSubjectFacets } from './refresh'
import { build, catalogFacets, search, subjectFacets } from './search'

let db: D1Database
let sqlite: DatabaseSync
const env = () => ({ DB: db }) as unknown as WorkerEnv

/**
 * Six preprints: four published (2020 CC BY with data; 2020 CC0 with data and a preregistration;
 * 2021 under a license the catalog no longer lists; one with no date, license or statements),
 * one withdrawn and one withdrawn and purged. Ada wrote three of them, and is listed twice on one.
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
             ('fffff', 6, 'Withdrawn preprint', NULL, 'withdrawn', '2020-01-01 10:00:00', '2020-01-01 10:00:00', 'by', 'available', 'available');
    UPDATE preprints SET removed_at = '2026-11-01', purged_at = '2026-11-02' WHERE id = 'fffff';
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
  function storeRow(key: string, value: unknown, at = '2026-11-25 00:00:00') {
    sqlite
      .prepare(
        'INSERT OR REPLACE INTO catalog_aggregates (key, value, computed_at) VALUES (?, ?, ?)',
      )
      .run(key, JSON.stringify(value), at)
  }

  it('holds what a live search of the subject gives', async () => {
    for (const id of ['s-cog', 's-mem', 's-soc']) {
      const live = await search(env(), { subject: [id], facets: true })
      expect(await subjectFacets(env(), id)).toEqual({ total: live.total, facets: live.facets })
    }
  })

  it("serves a subject's page from them, with the same list", async () => {
    const live = await search(env(), { subject: ['s-cog'], facets: true, sort: 'oldest' })
    storeRow('subject_facets:s-cog', { ...(await subjectFacets(env(), 's-cog')), total: 99 })
    const r = await search(env(), { subject: ['s-cog'], facets: true, sort: 'oldest' })
    expect(r.total).toBe(99)
    expect(r.facets).toEqual(live.facets)
    expect(r.results).toEqual(live.results)
  })

  it('computes a subject with any other filter, or one not stored, as before', async () => {
    for (const id of ['s-cog', 's-mem', 's-soc']) {
      storeRow(`subject_facets:${id}`, { ...(await subjectFacets(env(), id)), total: 99 })
    }
    expect((await search(env(), { subject: ['s-cog'], facets: true, q: 'memory' })).total).toBe(2)
    expect((await search(env(), { subject: ['s-cog'], facets: true, hasData: true })).total).toBe(2)
    expect((await search(env(), { subject: ['s-cog', 's-soc'], facets: true })).total).toBe(3)
    expect((await search(env(), { subject: ['s-cog'], state: 'all', facets: true })).total).toBe(3)
    expect((await search(env(), { subject: ['nope'], facets: true })).total).toBe(0)
    // Without facets the count is live too.
    expect((await search(env(), { subject: ['s-cog'] })).total).toBe(2)
  })

  it('refreshes one large subject a run, the never-computed first, and drops small ones', async () => {
    // Stored counts say s-cog and s-mem are large; s-soc has an old row but is not.
    storeRow('subject_counts', [
      { id: 's-cog', n: 9000 },
      { id: 's-mem', n: 6000 },
      { id: 's-soc', n: 10 },
    ])
    storeRow('subject_facets:s-soc', { total: 1 })
    storeRow('subject_facets:s-mem', { total: 1 }, '2026-01-01 00:00:00')
    const keys = () =>
      (
        sqlite
          .prepare(
            "SELECT key FROM catalog_aggregates WHERE key LIKE 'subject_facets:%' ORDER BY key",
          )
          .all() as { key: string }[]
      ).map((r) => r.key)

    await refreshSubjectFacets(env(), env())
    expect(keys()).toEqual(['subject_facets:s-cog', 'subject_facets:s-mem'])
    const row = (k: string) =>
      JSON.parse(
        (
          sqlite.prepare('SELECT value FROM catalog_aggregates WHERE key = ?').get(k) as {
            value: string
          }
        ).value,
      )
    expect(row('subject_facets:s-cog')).toEqual(await subjectFacets(env(), 's-cog'))
    // s-mem, months old, waited for the next run.
    expect(row('subject_facets:s-mem')).toEqual({ total: 1 })

    await refreshSubjectFacets(env(), env())
    expect(row('subject_facets:s-mem')).toEqual(await subjectFacets(env(), 's-mem'))

    // Both current: nothing to do.
    const before = sqlite.prepare('SELECT count(*) AS n FROM catalog_aggregates').get()
    await refreshSubjectFacets(env(), env())
    expect(sqlite.prepare('SELECT count(*) AS n FROM catalog_aggregates').get()).toEqual(before)
  })
})

describe('per_page 0', () => {
  it('gives the total and facets of a filtered search without a list', async () => {
    const full = await search(env(), { subject: ['s-cog'], facets: true })
    const bare = await search(env(), { subject: ['s-cog'], facets: true, perPage: 0 })
    expect(bare.results).toEqual([])
    expect(bare.perPage).toBe(0)
    expect(bare.total).toBe(full.total)
    expect(bare.facets).toEqual(full.facets)
  })

  it('gives the total of a search without facets, and of the whole catalog', async () => {
    expect((await search(env(), { q: 'memory', perPage: 0 })).total).toBe(2)
    const whole = await search(env(), { facets: true, perPage: 0 })
    expect(whole.total).toBe(4)
    expect(whole.results).toEqual([])
  })

  it('still answers a search FTS5 refuses with a 400', async () => {
    // FTS5 refusing at query time what toFts let through: now the facets query is the first.
    const stmt = { bind: () => stmt, all: async () => ({ results: [] }) }
    const DB = {
      prepare: () => stmt,
      batch: async () => {
        throw new Error('D1_ERROR: fts5: syntax error near "NEAR"')
      },
    }
    const refused = search({ DB } as unknown as WorkerEnv, {
      q: 'memory',
      facets: true,
      perPage: 0,
    })
    await expect(refused).rejects.toMatchObject({ status: 400 })
  })
})

describe('subjects in the facets of a broad search', () => {
  it('are left out above the limit, and say so', async () => {
    const r = await search(env(), { q: 'memory', facets: true }, { subjectFacetMax: 1 })
    expect(r.total).toBe(2)
    expect(r.facets!.subjects).toEqual([])
    expect(r.facets!.subjectsCounted).toBe(false)
    // Everything else is still counted.
    expect(r.facets!.years).toEqual([{ year: 2020, count: 2 }])
    expect(r.facets!.hasData).toBe(2)
  })

  it('are counted at or under it', async () => {
    const r = await search(env(), { q: 'memory', facets: true }, { subjectFacetMax: 2 })
    expect(r.facets!.subjects.map((s) => s.id).sort()).toEqual(['s-cog', 's-mem'])
    expect(r.facets!.subjectsCounted).toBeUndefined()
  })

  it('are always counted for the stored catalog facets', async () => {
    const f = await catalogFacets(env())
    expect(f.subjects.length).toBe(3)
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

  it('keeps to the state asked for, and never lists a purged preprint', async () => {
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

  it('counts "posted since a date" from the first-posted index, not every published one', () => {
    const b = build({ from: '2026-12-09' })
    expect(b.where[0]).toBe('+p.state = ?')
    const plan = sqlite
      .prepare(`EXPLAIN QUERY PLAN SELECT count(*) FROM ${b.from} WHERE ${b.where.join(' AND ')}`)
      .all(...(b.binds as string[])) as { detail: string }[]
    expect(plan.map((r) => r.detail).join(' ')).toMatch(/preprints_first_posted_idx/)
  })
})

describe('title order', () => {
  it('settles equal titles by seq', async () => {
    const r = await search(env(), { q: 'memory', sort: 'title' })
    expect(r.results.map((x) => x.id)).toEqual(['aaaaa', 'bbbbb'])
  })
})

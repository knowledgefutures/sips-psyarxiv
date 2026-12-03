// @vitest-environment node
import type { DatabaseSync } from 'node:sqlite'

import { beforeEach, describe, expect, it } from 'vitest'

import { createTestD1 } from '../../test/d1-sqlite'
import { FakeDoily } from './fake'
import {
  checkRegistrations,
  doiRegistration,
  osfDoiCandidates,
  parseOsfDois,
  queueOsfDois,
} from './osf-unregistered'
import { syncDois, type DoiDeps } from './sync'

const PREFIX = '10.31234'

let db: D1Database
let sqlite: DatabaseSync

function preprint(id: string, o: { source?: string; state?: string; purged?: boolean } = {}) {
  sqlite
    .prepare(
      `INSERT INTO preprints (id, seq, title, state, current_version, source, license_id, purged_at)
       VALUES (?, ?, ?, ?, 1, ?, 'cc-by', ?)`,
    )
    .run(
      id,
      Math.floor(Math.random() * 1e9),
      `Preprint ${id}`,
      o.state ?? 'published',
      o.source ?? 'osf',
      o.purged ? '2026-12-01 00:00:00' : null,
    )
}

function version(
  id: string,
  preprintId: string,
  n: number,
  o: { doi?: string | null; postedAt?: string; state?: string; ownRecord?: boolean } = {},
) {
  sqlite
    .prepare(
      `INSERT INTO preprint_versions (id, preprint_id, version, title, doi, posted_at, state,
         license_id, language)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'cc-by', 'en')`,
    )
    .run(
      id,
      preprintId,
      n,
      `Title ${id}`,
      o.doi === undefined ? `${PREFIX}/osf.io/${preprintId}_v${n}` : o.doi,
      o.postedAt ?? '2026-12-02 18:17:40',
      o.state ?? 'published',
    )
  if (o.ownRecord !== false) {
    sqlite
      .prepare(
        `INSERT INTO version_authors (version_id, position, person_id, name)
         VALUES (?, 0, 'osf:p1', 'Grace Hopper')`,
      )
      .run(id)
  }
}

const rows = () =>
  sqlite.prepare('SELECT version_id, status, stale FROM version_dois ORDER BY version_id').all()

beforeEach(() => {
  ;({ d1: db, sqlite } = createTestD1())
  sqlite
    .prepare(
      `INSERT OR REPLACE INTO licenses (id, name, url) VALUES ('cc-by', 'CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/')`,
    )
    .run()
})

describe('parseOsfDois', () => {
  it('takes DOIs, doi.org links and version ids, one per line or comma', () => {
    const { dois, bad } = parseOsfDois(
      `10.31234/osf.io/PZE25_v1\nhttps://doi.org/10.31234/osf.io/cah5t_v1, x6gy3_v2
       doi:10.31234/osf.io/x6gy3_v2  10.31234/osf.io/abcde  nonsense!`,
      PREFIX,
    )
    expect(dois).toEqual([
      '10.31234/osf.io/pze25_v1',
      '10.31234/osf.io/cah5t_v1',
      '10.31234/osf.io/x6gy3_v2',
    ])
    expect(bad).toEqual(['10.31234/osf.io/abcde', 'nonsense!'])
  })
})

describe('finding candidates', () => {
  it('only published OSF versions whose DOI is OSF’s name, with a record and no DOI row', async () => {
    preprint('aaaaa')
    version('aaaaa_v1', 'aaaaa', 1)
    preprint('bbbbb')
    version('bbbbb_v1', 'bbbbb', 1, { ownRecord: false })
    preprint('ccccc')
    version('ccccc_v1', 'ccccc', 1, { doi: `${PREFIX}/osf.io/ccccc` })
    preprint('ddddd', { source: 'native' })
    version('ddddd_v1', 'ddddd', 1, { doi: `${PREFIX}/osf.io/ddddd_v1` })
    preprint('eeeee', { state: 'withdrawn' })
    version('eeeee_v1', 'eeeee', 1, { state: 'withdrawn' })
    preprint('fffff', { purged: true })
    version('fffff_v1', 'fffff', 1)
    preprint('ggggg')
    version('ggggg_v1', 'ggggg', 1, { postedAt: '2026-11-30 10:00:00' })
    preprint('hhhhh')
    version('hhhhh_v1', 'hhhhh', 1)
    sqlite
      .prepare(
        `INSERT INTO version_dois (version_id, preprint_id, version) VALUES ('hhhhh_v1', 'hhhhh', 1)`,
      )
      .run()

    const bySince = await osfDoiCandidates(db, PREFIX, { since: '2026-12-02' })
    expect(bySince.candidates.map((c) => c.versionId)).toEqual(['aaaaa_v1'])
    expect(bySince.more).toBe(false)

    // Named: an older one comes in; one that fails a rule stays out however it is named.
    const named = await osfDoiCandidates(db, PREFIX, {
      dois: [`${PREFIX}/osf.io/ggggg_v1`, `${PREFIX}/osf.io/bbbbb_v1`, `${PREFIX}/osf.io/ddddd_v1`],
    })
    expect(named.candidates.map((c) => c.versionId)).toEqual(['ggggg_v1'])

    // Under another prefix nothing matches: a copy on 10.21428 never renames OSF's DOIs.
    expect((await osfDoiCandidates(db, '10.21428', { since: '2026-01-01' })).candidates).toEqual([])
    expect((await osfDoiCandidates(db, PREFIX, {})).candidates).toEqual([])
  })
})

describe('doi.org', () => {
  const answer = (status: number, body: unknown) =>
    (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch

  it("reads the handle API's response code", async () => {
    const d = '10.31234/osf.io/pze25_v1'
    expect(await doiRegistration(d, answer(200, { responseCode: 1 }))).toBe('registered')
    expect(await doiRegistration(d, answer(404, { responseCode: 100 }))).toBe('unregistered')
    expect(await doiRegistration(d, answer(500, {}))).toBe('unknown')
    expect(await doiRegistration(d, answer(200, { responseCode: 2 }))).toBe('unknown')
    const down = (async () => {
      throw new Error('offline')
    }) as unknown as typeof fetch
    expect(await doiRegistration(d, down)).toBe('unknown')
  })

  it('asks about every item and keeps their order', async () => {
    const asked: string[] = []
    const fetcher = (async (url: string) => {
      asked.push(url)
      return new Response(JSON.stringify({ responseCode: url.endsWith('_v2') ? 1 : 100 }), {
        status: 200,
      })
    }) as unknown as typeof fetch
    const items = Array.from({ length: 9 }, (_, i) => ({ doi: `10.31234/osf.io/a${i}_v${i % 3}` }))
    const out = await checkRegistrations(items, fetcher)
    expect(asked).toHaveLength(9)
    expect(asked[0]).toBe('https://doi.org/api/handles/10.31234/osf.io/a0_v0')
    expect(out.map((o) => o.registration)).toEqual(
      items.map((i) => (i.doi.endsWith('_v2') ? 'registered' : 'unregistered')),
    )
  })
})

describe('queueing', () => {
  it('adds a row the sweep sends under OSF’s own name, checked again at insert', async () => {
    preprint('aaaaa')
    version('aaaaa_v1', 'aaaaa', 1)
    preprint('bbbbb')
    version('bbbbb_v1', 'bbbbb', 1, { ownRecord: false })

    expect(await queueOsfDois(db, PREFIX, ['aaaaa_v1', 'bbbbb_v1', 'nope_v1'])).toEqual([
      'aaaaa_v1',
    ])
    // Again: nothing new.
    expect(await queueOsfDois(db, PREFIX, ['aaaaa_v1'])).toEqual([])
    expect(rows()).toEqual([{ version_id: 'aaaaa_v1', status: 'pending', stale: 1 }])

    const doily = new FakeDoily({ prefixes: [PREFIX], mode: 'live' })
    const deps: DoiDeps = {
      db,
      appUrl: 'https://www.psyarxiv.org',
      settings: { prefix: PREFIX },
      registrar: doily,
      published: async () => {},
    }
    expect(await syncDois(deps)).toEqual({ aaaaa_v1: 'sent' })
    expect([...doily.deposits.values()].map((d) => d.doi)).toEqual([`${PREFIX}/osf.io/aaaaa_v1`])
    const sent = [...doily.inputs.values()][0]!
    expect(sent.url).toBe('https://www.psyarxiv.org/preprint/aaaaa/v1')
  })

  it('a DOI Crossref has after all is refused, never overwritten', async () => {
    preprint('aaaaa')
    version('aaaaa_v1', 'aaaaa', 1)
    await queueOsfDois(db, PREFIX, ['aaaaa_v1'])
    const doily = new FakeDoily({ prefixes: [PREFIX], mode: 'live' })
    doily.crossref.add(`${PREFIX}/osf.io/aaaaa_v1`)
    const deps: DoiDeps = {
      db,
      appUrl: 'https://www.psyarxiv.org',
      settings: { prefix: PREFIX },
      registrar: doily,
      published: async () => {},
    }
    expect(await syncDois(deps)).toEqual({ aaaaa_v1: 'failed' })
    expect(doily.deposits.size).toBe(0)
    expect(
      sqlite.prepare('SELECT doi FROM preprint_versions WHERE id = ?').get('aaaaa_v1'),
    ).toEqual({ doi: `${PREFIX}/osf.io/aaaaa_v1` })
  })
})

// @vitest-environment node
import type { DatabaseSync } from 'node:sqlite'

import { beforeEach, describe, expect, it } from 'vitest'

import type { OsfResource } from '../../tools/osf/model.mjs'
import { createTestD1 } from '../test/d1-sqlite'
import type { WorkerEnv } from './env'
import { plan, readSyncState, SYNC_FROM, syncFromOsf, watermark } from './osf-sync'

let sqlite: DatabaseSync
let env: WorkerEnv
/** What the fake OSF holds: every version of every work. */
let osf: OsfResource[]
let throttle: boolean
let calls: string[]

const contributor = (uid: string, name: string, index = 0) => ({
  id: `c-${uid}`,
  attributes: { index, bibliographic: true, permission: 'admin', unregistered_contributor: null },
  relationships: { users: { data: { id: uid } } },
  embeds: {
    users: {
      data: {
        id: uid,
        attributes: {
          full_name: name,
          given_name: name.split(' ')[0],
          family_name: name.split(' ')[1],
          date_registered: '2020-01-01T00:00:00',
          external_identity: {},
          employment: [],
        },
      },
    },
  },
})

function version(guid: string, n: number, o: Record<string, unknown> = {}): OsfResource {
  return {
    id: `${guid}_v${n}`,
    type: 'preprints',
    attributes: {
      title: `Paper ${guid} v${n}`,
      description: 'An abstract about memory.',
      version: n,
      reviews_state: 'accepted',
      date_created: `2026-11-0${n}T10:00:00.000000`,
      date_published: `2026-11-0${n}T12:00:00.000000`,
      date_modified: `2026-11-0${n}T12:00:00.000000`,
      subjects: [[{ id: 'sub-psy', text: 'Psychology' }]],
      tags: ['memory'],
      has_coi: false,
      doi: null,
      has_data_links: 'no',
      data_links: [],
      has_prereg_links: 'no',
      prereg_links: [],
      ...o,
    },
    relationships: {
      license: { data: { id: 'lic-by' } },
      primary_file: { data: { id: `file-${guid}-${n}` } },
      node: { data: null },
    },
    embeds: {
      contributors: { data: [contributor('u-ada', 'Ada Lovelace')], links: { meta: { total: 1 } } },
    },
    links: {
      html: `https://osf.io/preprints/psyarxiv/${guid}_v${n}/`,
      preprint_doi: `https://doi.org/10.31234/osf.io/${guid}_v${n}`,
    },
  }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/vnd.api+json' },
  })

const fakeOsf: typeof fetch = async (input) => {
  const url = new URL(String(input))
  calls.push(url.pathname + url.search)
  if (throttle) return new Response('', { status: 429 })
  const path = url.pathname.replace('/v2', '')
  if (path === '/providers/preprints/psyarxiv/preprints/') {
    const gt = url.searchParams.get('filter[date_modified][gt]') ?? ''
    const data = osf
      .filter((v) => String(v.attributes['date_modified']) > gt)
      .sort((a, b) =>
        String(a.attributes['date_modified']).localeCompare(String(b.attributes['date_modified'])),
      )
    return json({ data, links: { next: null } })
  }
  const versions = /^\/preprints\/([a-z0-9]+)\/versions\/$/.exec(path)
  if (versions?.[1] === 'broke') return json({}, 500)
  if (versions) {
    const data = osf.filter((v) => v.id.startsWith(`${versions[1]}_v`))
    return data.length ? json({ data, links: { next: null } }) : json({}, 404)
  }
  const node = /^\/nodes\/([a-z0-9]+)\/$/.exec(path)
  if (node) {
    if (node[1] === 'gone1') return json({}, 410)
    if (node[1] === 'priv1') return json({}, 403)
    if (node[1] === 'priv2') return json({}, 401)
    return json({ data: { id: node[1], attributes: { public: true } } })
  }
  if (/^\/files\/[^/]+\/versions\/$/.test(path)) {
    return json({
      data: [
        {
          id: '1',
          attributes: { date_created: '2026-11-01T10:00:00', size: 1234 },
          links: { download: `https://osf.io/download/${path.split('/')[2]}/?revision=1` },
        },
      ],
      links: { next: null },
    })
  }
  return json({}, 404)
}

const run = () => syncFromOsf(env, { fetcher: fakeOsf, gapMs: 0 })
const one = <T>(sql: string, ...params: (string | number)[]) =>
  sqlite.prepare(sql).get(...params) as T

beforeEach(() => {
  const d1 = createTestD1()
  sqlite = d1.sqlite
  env = { DB: d1.d1, OSF_SYNC: '1', APP_URL: 'https://next.psyarxiv.org' } as unknown as WorkerEnv
  sqlite.exec(
    `INSERT INTO subjects (id, name, depth, position, active) VALUES ('sub-psy', 'Psychology', 0, 0, 1)`,
  )
  sqlite.exec(
    `INSERT INTO licenses (id, name, short_name, selectable) VALUES ('lic-by', 'CC-By', 'CC BY 4.0', 1)`,
  )
  osf = []
  throttle = false
  calls = []
})

describe('the rolling OSF sync', () => {
  it('does nothing unless switched on', async () => {
    env = { ...env, OSF_SYNC: '0' } as WorkerEnv
    osf = [version('abcde', 1)]
    await run()
    expect(calls).toEqual([])
  })

  it('brings in a work posted on OSF, searchable, with its file queued for copying', async () => {
    osf = [version('abcde', 1)]
    await run()
    const p = one<Record<string, unknown>>(`SELECT * FROM preprints WHERE id = 'abcde'`)
    expect(p).toMatchObject({
      state: 'published',
      source: 'osf',
      current_version: 1,
      title: 'Paper abcde v1',
      first_author: 'Ada Lovelace',
      license_id: 'lic-by',
      osf_submitter_id: 'osf:u-ada',
    })
    expect(p['seq']).toBeGreaterThan(0)
    expect(
      one<{ doi: string }>(`SELECT doi FROM preprint_versions WHERE id = 'abcde_v1'`).doi,
    ).toBe('10.31234/osf.io/abcde_v1')
    expect(
      one<{ n: number }>(
        `SELECT count(*) AS n FROM preprints_fts f JOIN preprints p ON p.seq = f.rowid WHERE preprints_fts MATCH 'memory'`,
      ).n,
    ).toBe(1)
    expect(
      one<{ n: number }>(`SELECT count(*) AS n FROM osf_files WHERE preprint_id = 'abcde'`).n,
    ).toBe(1)
    expect(
      one<{ permission: string }>(`SELECT permission FROM preprint_permissions`).permission,
    ).toBe('admin')
    expect(one<{ kind: string }>(`SELECT kind FROM events WHERE entity_id = 'abcde'`).kind).toBe(
      'osf_synced',
    )

    const state = await readSyncState(env.DB)
    expect(state.since).toBe('2026-11-01T12:00:00.000000')
    expect(state.totals).toMatchObject({ works: 1, newWorks: 1, newVersions: 1 })

    // Nothing new: caught up, and the next minute doesn't ask again.
    await run()
    expect((await readSyncState(env.DB)).caughtUpAt).toBeTruthy()
    const asked = calls.length
    await run()
    expect(calls.length).toBe(asked)
  })

  it('adds a new version and keeps a claim and a withdrawal made here', async () => {
    osf = [version('abcde', 1)]
    await run()
    sqlite.exec(`UPDATE preprints SET submitter_id = 'user-1', publication_doi = '10.1/mine',
      state = 'withdrawn', withdrawn_at = '2026-11-20 00:00:00', withdrawal_reason = 'Duplicate'
      WHERE id = 'abcde'`)
    sqlite.exec(`UPDATE preprint_versions SET state = 'withdrawn' WHERE preprint_id = 'abcde'`)

    osf.push(version('abcde', 2, { doi: '10.1/osf', date_modified: '2026-11-25T09:00:00.000000' }))
    await run()
    const p = one<Record<string, unknown>>(`SELECT * FROM preprints WHERE id = 'abcde'`)
    expect(p).toMatchObject({
      current_version: 2,
      submitter_id: 'user-1',
      publication_doi: '10.1/mine',
      state: 'withdrawn',
      withdrawal_reason: 'Duplicate',
    })
    const states = sqlite
      .prepare(
        `SELECT id, state FROM preprint_versions WHERE preprint_id = 'abcde' ORDER BY version`,
      )
      .all()
    expect(states).toEqual([
      { id: 'abcde_v1', state: 'withdrawn' },
      { id: 'abcde_v2', state: 'withdrawn' },
    ])
  })

  it('takes a withdrawal made on OSF, files removed', async () => {
    osf = [version('abcde', 1)]
    await run()
    osf = [
      version('abcde', 1, {
        reviews_state: 'withdrawn',
        date_withdrawn: '2026-11-30T08:00:00.000000',
        withdrawal_justification: 'Error in analysis',
        date_modified: '2026-11-30T08:00:00.000000',
      }),
    ]
    await run()
    expect(
      one(
        `SELECT state, withdrawal_reason, removed_at, removal_category FROM preprints WHERE id = 'abcde'`,
      ),
    ).toEqual({
      state: 'withdrawn',
      withdrawal_reason: 'Error in analysis',
      removed_at: '2026-11-30 08:00:00',
      removal_category: 'osf',
    })
    expect((await readSyncState(env.DB)).totals?.withdrawn).toBe(1)
  })

  it('leaves the work as a version accepted here made it', async () => {
    osf = [version('abcde', 1)]
    await run()
    sqlite.exec(`INSERT INTO preprint_versions (id, preprint_id, version, title, state)
      VALUES ('native-v2', 'abcde', 2, 'Revised here', 'published')`)
    sqlite.exec(
      `UPDATE preprints SET current_version = 2, title = 'Revised here' WHERE id = 'abcde'`,
    )
    osf = [
      version('abcde', 1, { title: 'Edited on OSF', date_modified: '2026-11-28T00:00:00.000000' }),
    ]
    await run()
    expect(one(`SELECT title, current_version FROM preprints WHERE id = 'abcde'`)).toEqual({
      title: 'Revised here',
      current_version: 2,
    })
    expect(one(`SELECT title FROM preprint_versions WHERE id = 'abcde_v1'`)).toEqual({
      title: 'Edited on OSF',
    })
  })

  it('records whether a linked OSF project is public, private or gone, once', async () => {
    const linked = (guid: string, node: string) => {
      const v = version(guid, 1)
      v.relationships!['node'] = { data: { id: node } }
      return v
    }
    osf = [
      linked('aaaaa', 'pub01'),
      linked('bbbbb', 'priv1'),
      linked('ccccc', 'gone1'),
      linked('ddddd', 'priv2'),
    ]
    await run()
    expect(
      sqlite.prepare(`SELECT id, osf_node_id, osf_node_status FROM preprints ORDER BY id`).all(),
    ).toEqual([
      { id: 'aaaaa', osf_node_id: 'pub01', osf_node_status: 'public' },
      { id: 'bbbbb', osf_node_id: 'priv1', osf_node_status: 'private' },
      { id: 'ccccc', osf_node_id: 'gone1', osf_node_status: 'deleted' },
      { id: 'ddddd', osf_node_id: 'priv2', osf_node_status: 'private' },
    ])
    // Synced again for an edit: the status is kept, not asked for again.
    calls = []
    osf[0]!.attributes['date_modified'] = '2026-11-29T00:00:00.000000'
    await run()
    expect(calls.some((c) => c.includes('/nodes/'))).toBe(false)
  })

  it('passes over a work it cannot read, and goes on with the rest', async () => {
    osf = [version('broke', 1), version('abcde', 2)]
    await run()
    expect(one<{ id: string }>(`SELECT id FROM preprints`).id).toBe('abcde')
    const s = await readSyncState(env.DB)
    expect(s.failed).toEqual([
      expect.objectContaining({ id: 'broke', error: expect.stringMatching(/500/) }),
    ])
    expect(s.since).toBe('2026-11-02T12:00:00.000000')
  })

  it('pauses when OSF throttles, and keeps its place', async () => {
    osf = [version('abcde', 1)]
    throttle = true
    await run()
    const s = await readSyncState(env.DB)
    expect(s.since).toBe(SYNC_FROM)
    expect(s.pausedUntil).toBeGreaterThan(Date.now())
    expect(s.leaseUntil).toBe(0)
    expect(s.lastError).toMatch(/throttled/)
    expect(one<{ n: number }>(`SELECT count(*) AS n FROM preprints`).n).toBe(0)
  })
})

describe('watermark', () => {
  const at = (id: string, t: string) => ({ id, attributes: { date_modified: t } }) as OsfResource
  const items = [at('a_v1', 't1'), at('b_v1', 't2'), at('a_v2', 't3'), at('c_v1', 't4')]

  it('orders works by their first change', () => {
    expect(plan(items)).toEqual(['a', 'b', 'c'])
  })

  it('stops before the first change whose work was not synced', () => {
    expect(watermark(items, new Set(['a', 'b', 'c']), 't0')).toBe('t4')
    expect(watermark(items, new Set(['a', 'b']), 't0')).toBe('t3')
    expect(watermark(items, new Set(['a']), 't0')).toBe('t1')
    expect(watermark(items, new Set(), 't0')).toBe('t0')
  })
})

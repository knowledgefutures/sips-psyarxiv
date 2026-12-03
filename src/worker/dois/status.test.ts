// @vitest-environment node
import type { DatabaseSync } from 'node:sqlite'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createTestD1 } from '../../test/d1-sqlite'
import { FakeDoily } from './fake'
import { DEFAULT_DOI_SETTINGS } from './scheme'
import { doiStatus } from './status'
import type { DoiDeps } from './sync'

let sqlite: DatabaseSync
let deps: DoiDeps
let doily: FakeDoily
let waiting: Promise<unknown>[]
const purged: string[] = []
const ctx = { waitUntil: (p: Promise<unknown>) => void waiting.push(p) }
const env = { APP_URL: 'https://next.psyarxiv.org' }

function row(version: number, cols: Record<string, string | number | null>) {
  const all = { version_id: `ver-${version}`, preprint_id: 'abc23', version, ...cols }
  const keys = Object.keys(all)
  sqlite
    .prepare(
      `INSERT INTO version_dois (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`,
    )
    .run(...Object.values(all))
}

const status = async () => {
  const s = await doiStatus(env, deps, ctx, 'abc23')
  await Promise.all(waiting)
  waiting = []
  return s
}

beforeEach(() => {
  let db: D1Database
  ;({ d1: db, sqlite } = createTestD1())
  doily = new FakeDoily({ prefixes: ['10.21428'], mode: 'test' })
  deps = {
    db,
    appUrl: env.APP_URL,
    settings: DEFAULT_DOI_SETTINGS,
    registrar: doily,
    published: async () => {},
  }
  waiting = []
  purged.length = 0
  vi.stubGlobal('caches', {
    default: { delete: async (req: Request) => void purged.push(new URL(req.url).pathname) },
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('doiStatus', () => {
  it('answers public fields only: the DOI once registered, and whether it is a test one', async () => {
    row(1, { doi: '10.21428/live000001', status: 'registered', mode: 'live' })
    row(2, { doi: '10.21428/test000002', status: 'registered', mode: 'test' })
    row(3, { doi: '10.21428/fail000003', status: 'failed', mode: 'test', error: 'secret reason' })
    row(4, { doi: '10.21428/pend000004', status: 'pending', mode: 'test' })
    expect(await status()).toEqual({
      canRegister: true,
      versions: [
        { version: 1, state: 'registered', doi: '10.21428/live000001', test: false },
        { version: 2, state: 'registered', doi: '10.21428/test000002', test: true },
        { version: 3, state: 'failed', doi: null, test: false },
        { version: 4, state: 'pending', doi: null, test: false },
      ],
      base: null,
    })
  })

  it('answers the base DOI on its own, apart from the versions', async () => {
    row(1, { doi: '10.21428/abc23_v1', status: 'registered', mode: 'test' })
    row(0, {
      version_id: 'base:abc23',
      kind: 'base',
      doi: '10.21428/abc23',
      status: 'registered',
      mode: 'live',
    })
    expect(await status()).toEqual({
      canRegister: true,
      versions: [{ version: 1, state: 'registered', doi: '10.21428/abc23_v1', test: true }],
      base: { version: 0, state: 'registered', doi: '10.21428/abc23', test: false },
    })
  })

  it('checks a queued deposit with Doily once per 15 seconds, however many ask', async () => {
    const d = await doily.create({ url: 'https://x.org', title: 'T' } as never, {
      doi: '10.21428/abc23_v1',
      idempotencyKey: 'k',
    })
    await doily.submit(d.id)
    row(1, {
      doi: d.doi,
      deposit_id: d.id,
      status: 'pending',
      mode: 'test',
      deposit_status: 'queued',
      stale: 0,
      sent_at: '2026-01-01 00:00:00',
    })
    doily.settle(d.id, 'registered')

    // The answer goes first; the check runs after it.
    const [first] = await Promise.all([doiStatus(env, deps, ctx, 'abc23'), status()])
    expect(first.versions[0]!.state).toBe('pending')
    expect(doily.getCalls).toHaveLength(1)
    expect((await status()).versions[0]).toEqual({
      version: 1,
      state: 'registered',
      doi: d.doi,
      test: true,
    })
    // Registered a moment ago: this colo's cached record is cleared.
    expect(purged).toContain('/api/v1/preprints/abc23')
  })

  it('leaves a deposit just sent, and one not yet at Doily, alone', async () => {
    row(1, { status: 'pending', stale: 1 })
    row(2, {
      doi: '10.21428/aaaaaaaaaa',
      deposit_id: 'dep_x',
      status: 'pending',
      deposit_status: 'queued',
      sent_at: new Date().toISOString().slice(0, 19).replace('T', ' '),
    })
    await status()
    expect(doily.getCalls).toHaveLength(0)
    expect(purged).toEqual([])
  })
})

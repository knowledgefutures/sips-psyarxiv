// @vitest-environment node
import type { DatabaseSync } from 'node:sqlite'

import type { Deposit } from '@knowledgefutures/sdk/doily'
import { signWebhook } from '@knowledgefutures/sdk/doily/testing'
import { beforeEach, describe, expect, it } from 'vitest'

import { createTestD1 } from '../../test/d1-sqlite'
import { DEFAULT_DOI_SETTINGS } from './scheme'
import type { DoiDeps } from './sync'
import { receiveDoiEvent } from './webhook'

const SECRET = 'webhook-secret'
let sqlite: DatabaseSync
let deps: DoiDeps

const deposit = (over: Partial<Deposit> = {}): Deposit => ({
  id: 'dep_1',
  doi: '10.21428/k7f2m9qxa3',
  parentDepositId: null,
  url: 'https://next.psyarxiv.org/preprint/abc23/v1',
  title: 'T',
  kind: 'preprint',
  registrar: 'crossref',
  mode: 'test',
  status: 'registered',
  error: null,
  submittedAt: '2026-11-20T10:00:00.000Z',
  registeredAt: '2026-11-20T10:05:00.000Z',
  createdAt: '2026-11-20T09:59:00.000Z',
  updatedAt: '2026-11-20T10:05:00.000Z',
  ...over,
})

async function post(body: unknown, sign: string | null = SECRET): Promise<Response> {
  const text = JSON.stringify(body)
  const req = new Request('https://next.psyarxiv.org/api/doi-events', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(sign ? { 'x-doily-signature': await signWebhook(text, sign) } : {}),
    },
    body: text,
  })
  return (await receiveDoiEvent(req, SECRET, deps)).response
}

const state = () =>
  sqlite.prepare('SELECT status, mode FROM version_dois WHERE version_id = ?').get('ver-1') as {
    status: string
    mode: string | null
  }
const publicDoi = () =>
  (
    sqlite.prepare("SELECT doi FROM preprint_versions WHERE id = 'ver-1'").get() as {
      doi: string | null
    }
  ).doi

beforeEach(() => {
  let db: D1Database
  ;({ d1: db, sqlite } = createTestD1())
  sqlite
    .prepare(
      `INSERT INTO preprint_versions (id, preprint_id, version, title) VALUES ('ver-1', 'abc23', 1, 'T')`,
    )
    .run()
  sqlite
    .prepare(
      `INSERT INTO version_dois (version_id, preprint_id, version, doi, deposit_id, stale)
       VALUES ('ver-1', 'abc23', 1, '10.21428/k7f2m9qxa3', 'dep_1', 0)`,
    )
    .run()
  deps = {
    db,
    appUrl: 'https://next.psyarxiv.org',
    settings: DEFAULT_DOI_SETTINGS,
    registrar: null,
    published: async () => {},
  }
})

describe('receiveDoiEvent', () => {
  it('applies a signed event: a live DOI goes public', async () => {
    const res = await post({ event: 'deposit.registered', deposit: deposit({ mode: 'live' }) })
    expect(res.status).toBe(204)
    expect(state()).toEqual({ status: 'registered', mode: 'live' })
    expect(publicDoi()).toBe('10.21428/k7f2m9qxa3')
  })

  it('a test DOI is registered on the row only', async () => {
    expect((await post({ event: 'deposit.registered', deposit: deposit() })).status).toBe(204)
    expect(state()).toEqual({ status: 'registered', mode: 'test' })
    expect(publicDoi()).toBeNull()
  })

  it('refuses a missing or wrong signature, and changes nothing', async () => {
    expect((await post({ event: 'deposit.registered', deposit: deposit() }, null)).status).toBe(401)
    expect(
      (await post({ event: 'deposit.registered', deposit: deposit() }, 'someone-else')).status,
    ).toBe(401)
    expect(state().status).toBe('pending')
    expect(publicDoi()).toBeNull()
  })

  it('refuses a signed body that is not an event', async () => {
    expect((await post({ hello: 'world' })).status).toBe(400)
  })

  it('answers 503 when no webhook secret is set here', async () => {
    const req = new Request('https://x.org/api/doi-events', { method: 'POST', body: '{}' })
    expect((await receiveDoiEvent(req, undefined, deps)).response.status).toBe(503)
  })

  it('acknowledges repeats and deposits that are not ours', async () => {
    const event = { event: 'deposit.registered', deposit: deposit() }
    expect((await post(event)).status).toBe(204)
    expect((await post(event)).status).toBe(204)
    expect(
      (await post({ ...event, deposit: deposit({ id: 'dep_x', doi: '10.21428/other' }) })).status,
    ).toBe(204)
    expect(
      sqlite.prepare("SELECT count(*) AS n FROM events WHERE kind = 'doi_registered'").get(),
    ).toEqual({ n: 1 })
  })

  it('ignores an event older than what was applied', async () => {
    await post({ event: 'deposit.registered', deposit: deposit() })
    await post({
      event: 'deposit.failed',
      deposit: deposit({ status: 'failed', error: 'late', updatedAt: '2026-11-20T10:01:00.000Z' }),
    })
    expect(state().status).toBe('registered')
  })

  it('records a refusal without showing the DOI', async () => {
    await post({
      event: 'deposit.failed',
      deposit: deposit({ status: 'failed', error: 'Crossref: invalid ORCID', registeredAt: null }),
    })
    expect(state().status).toBe('failed')
    expect(publicDoi()).toBeNull()
  })
})

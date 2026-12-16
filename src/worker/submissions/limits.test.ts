// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createTestD1 } from '../../test/d1-sqlite'
import type { UserRow, WorkerEnv } from '../env'
import { HttpError } from '../http'
import {
  checkDailyLimit,
  DAILY_SUBMISSIONS,
  dailyLimitFor,
  NEW_ACCOUNT_DAILY_SUBMISSIONS,
  verifyTurnstile,
} from './limits'

describe('dailyLimitFor', () => {
  const now = Date.parse('2026-11-24T12:00:00Z')
  it('gives accounts under a week the lower cap', () => {
    expect(dailyLimitFor('2026-11-22 12:00:00', now)).toBe(NEW_ACCOUNT_DAILY_SUBMISSIONS)
    expect(dailyLimitFor('2026-11-01 12:00:00', now)).toBe(DAILY_SUBMISSIONS)
  })
})

describe('checkDailyLimit', () => {
  function setup() {
    const { d1, sqlite } = createTestD1()
    sqlite.exec(`
      INSERT INTO users (id, email, name, created_at) VALUES
        ('ada', 'ada@x.org', 'Ada', '2026-01-01 00:00:00'),
        ('bea', 'bea@x.org', 'Bea', '2026-01-01 00:00:00');
      INSERT INTO submissions (id, submitter_id, state, source) VALUES ('s1', 'ada', 'pending', 'native');`)
    let n = 0
    const event = (kind: string, actor = 'ada', when = "datetime('now', '-1 hour')") =>
      sqlite.exec(`INSERT INTO events (id, entity_type, entity_id, actor_id, kind, created_at)
        VALUES ('e${++n}', 'submission', 's1', '${actor}', '${kind}', ${when})`)
    const env = { DB: d1 } as unknown as WorkerEnv
    const user = (id: string) =>
      ({ id, role: 'author', createdAt: '2026-01-01 00:00:00' }) as UserRow
    return { env, user, event }
  }

  it('counts each submit of one draft, so take back and submit again is capped', async () => {
    const { env, user, event } = setup()
    for (let i = 1; i < DAILY_SUBMISSIONS; i++) event('submitted')
    await expect(checkDailyLimit(env, user('ada'))).resolves.toBeUndefined()
    event('submitted')
    await expect(checkDailyLimit(env, user('ada'))).rejects.toBeInstanceOf(HttpError)
  })

  it("counts against the submitter's cap, whoever presses Submit", async () => {
    const { env, user, event } = setup()
    for (let i = 0; i < DAILY_SUBMISSIONS; i++) event('submitted', 'bea')
    await expect(checkDailyLimit(env, user('bea'), 'ada')).rejects.toBeInstanceOf(HttpError)
    await expect(checkDailyLimit(env, user('bea'))).resolves.toBeUndefined()
  })

  it('leaves out resubmits after revisions and submits over a day old', async () => {
    const { env, user, event } = setup()
    for (let i = 0; i < DAILY_SUBMISSIONS; i++) {
      event('resubmitted')
      event('submitted', 'ada', "datetime('now', '-2 days')")
    }
    await expect(checkDailyLimit(env, user('ada'))).resolves.toBeUndefined()
  })

  it('exempts staff', async () => {
    const { env, event } = setup()
    for (let i = 0; i < DAILY_SUBMISSIONS; i++) event('submitted')
    const mod = { id: 'ada', role: 'moderator', createdAt: '2026-01-01 00:00:00' } as UserRow
    await expect(checkDailyLimit(env, mod)).resolves.toBeUndefined()
  })
})

describe('verifyTurnstile', () => {
  afterEach(() => vi.unstubAllGlobals())
  const env = (secret?: string) => ({ TURNSTILE_SECRET_KEY: secret }) as unknown as WorkerEnv

  it('does nothing until Turnstile is set up', async () => {
    await expect(verifyTurnstile(env(), undefined, undefined)).resolves.toBeUndefined()
  })

  it('asks for the check when set up', async () => {
    await expect(verifyTurnstile(env('s'), undefined, undefined)).rejects.toBeInstanceOf(HttpError)
  })

  it('passes and fails on what Cloudflare says', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ success: true })),
    )
    await expect(verifyTurnstile(env('s'), 't', '1.2.3.4')).resolves.toBeUndefined()
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ success: false })),
    )
    await expect(verifyTurnstile(env('s'), 't', undefined)).rejects.toBeInstanceOf(HttpError)
  })
})

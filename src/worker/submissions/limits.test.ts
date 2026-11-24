import { afterEach, describe, expect, it, vi } from 'vitest'

import type { WorkerEnv } from '../env'
import { HttpError } from '../http'
import {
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

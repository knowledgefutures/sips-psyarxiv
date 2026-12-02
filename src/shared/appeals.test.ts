import { describe, expect, it } from 'vitest'

import { appealRule } from './appeals'

const now = new Date('2026-12-02T12:00:00Z')

describe('appealing a rejection', () => {
  it('is open for 30 days after a rejection', () => {
    const r = appealRule({
      state: 'rejected',
      appealState: null,
      decidedAt: '2026-11-20 09:00:00',
      now,
    })
    expect(r).toEqual({ ok: true, until: '2026-12-20T09:00:00.000Z' })
    const late = appealRule({
      state: 'rejected',
      appealState: null,
      decidedAt: '2026-10-30 09:00:00',
      now,
    })
    expect(late).toMatchObject({ ok: false, status: 'closed' })
  })

  it('is never open for a decline or an undecided submission', () => {
    expect(
      appealRule({ state: 'declined', appealState: null, decidedAt: '2026-12-01 09:00:00', now }),
    ).toMatchObject({ ok: false, status: 'not_eligible' })
    for (const state of ['pending', 'accepted', 'revisions_requested'] as const)
      expect(
        appealRule({ state, appealState: null, decidedAt: '2026-12-01 09:00:00', now }).ok,
      ).toBe(false)
  })

  it('takes one appeal per decision', () => {
    for (const appealState of ['requested', 'denied', 'granted'] as const)
      expect(
        appealRule({ state: 'rejected', appealState, decidedAt: '2026-12-01 09:00:00', now }),
      ).toMatchObject({ ok: false, status: appealState })
  })
})

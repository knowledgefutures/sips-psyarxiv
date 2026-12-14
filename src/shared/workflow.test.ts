import { describe, expect, it } from 'vitest'

import { ACTIONS, authorActions, canTake, wasTakenBack } from './workflow'

describe('taking a submission back to edit', () => {
  it('is open to the author only while it waits for a decision, and goes back to a draft', () => {
    expect(canTake('retract', 'pending')).toBe(true)
    for (const s of ['draft', 'revisions_requested', 'accepted', 'rejected'] as const)
      expect(canTake('retract', s)).toBe(false)
    expect(ACTIONS.retract.to).toBe('draft')
    expect(authorActions('pending')).toEqual(['retract', 'cancel'])
  })

  it('marks a draft with a submitted date as taken back, and nothing else', () => {
    expect(wasTakenBack({ state: 'draft', submittedAt: '2026-12-08 08:18:38' })).toBe(true)
    expect(wasTakenBack({ state: 'draft', submittedAt: null })).toBe(false)
    expect(wasTakenBack({ state: 'pending', submittedAt: '2026-12-08 08:18:38' })).toBe(false)
  })
})

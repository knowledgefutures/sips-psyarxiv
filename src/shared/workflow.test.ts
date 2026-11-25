import { describe, expect, it } from 'vitest'

import { ACTIONS, authorActions, canTake } from './workflow'

describe('taking a submission back to edit (#76, #134)', () => {
  it('is open to the author only while it waits for a decision, and goes back to a draft', () => {
    expect(canTake('retract', 'pending')).toBe(true)
    for (const s of ['draft', 'revisions_requested', 'accepted', 'rejected'] as const)
      expect(canTake('retract', s)).toBe(false)
    expect(ACTIONS.retract.to).toBe('draft')
    expect(authorActions('pending')).toEqual(['retract', 'cancel'])
  })
})

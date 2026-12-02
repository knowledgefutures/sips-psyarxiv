import { describe, expect, it } from 'vitest'

import { changeRule, replacesLine, type ChangeFacts } from './decision-change'

const base: ChangeFacts = {
  role: 'moderator',
  userId: 'm1',
  source: 'native',
  state: 'rejected',
  decidedBy: 'm1',
}
const live = { published: true, latest: true, newerOpen: false, doi: 'unsent' as const }

describe('changing a decision', () => {
  it('lets a moderator change their own decision to any other outcome', () => {
    expect(changeRule(base)).toEqual({
      ok: true,
      targets: ['accept', 'request_revisions', 'decline'],
    })
  })

  it("keeps a moderator from changing someone else's, but not an admin", () => {
    expect(changeRule({ ...base, decidedBy: 'm2' }).ok).toBe(false)
    expect(changeRule({ ...base, decidedBy: 'm2', role: 'admin' }).ok).toBe(true)
    expect(changeRule({ ...base, decidedBy: null, role: 'admin' }).ok).toBe(true)
  })

  it('has nothing to change before a decision, after a cancel, or on OSF', () => {
    for (const state of ['draft', 'pending', 'canceled'] as const)
      expect(changeRule({ ...base, state }).ok).toBe(false)
    expect(changeRule({ ...base, source: 'osf', role: 'admin' }).ok).toBe(false)
  })

  it('takes back an accept only while its DOI has not gone to Doily', () => {
    const accepted = { ...base, state: 'accepted' as const }
    expect(changeRule({ ...accepted, accepted: live })).toEqual({
      ok: true,
      targets: ['request_revisions', 'reject', 'decline'],
    })
    expect(changeRule({ ...accepted, accepted: { ...live, doi: 'none' } }).ok).toBe(true)
    for (const doi of ['sending', 'sent'] as const)
      expect(changeRule({ ...accepted, role: 'admin', accepted: { ...live, doi } }).ok).toBe(false)
  })

  it('leaves an accept alone once the preprint has moved on', () => {
    const accepted = { ...base, state: 'accepted' as const, role: 'admin' as const }
    expect(changeRule({ ...accepted, accepted: { ...live, published: false } }).ok).toBe(false)
    expect(changeRule({ ...accepted, accepted: { ...live, latest: false } }).ok).toBe(false)
    expect(changeRule({ ...accepted, accepted: { ...live, newerOpen: true } }).ok).toBe(false)
    expect(changeRule(accepted).ok).toBe(false)
  })

  it('names the decision it replaces', () => {
    expect(replacesLine('2026-12-02 14:03:00')).toBe(
      'This replaces our decision of December 2, 2026.',
    )
    expect(replacesLine(null)).toBe('This replaces our earlier decision.')
  })
})

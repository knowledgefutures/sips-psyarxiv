import { describe, expect, it } from 'vitest'

import { isRealDoi, pollDelay, shownDoi } from './dois'

describe('isRealDoi', () => {
  it('only a live, registered DOI', () => {
    expect(isRealDoi({ status: 'registered', mode: 'live' })).toBe(true)
    expect(isRealDoi({ status: 'registered', mode: 'test' })).toBe(false)
    expect(isRealDoi({ status: 'registered', mode: 'simulated' })).toBe(false)
    expect(isRealDoi({ status: 'pending', mode: 'live' })).toBe(false)
  })
})

describe('shownDoi', () => {
  const live = (state: 'pending' | 'registered' | 'failed', doi: string | null, test = false) => ({
    version: 1,
    state,
    doi,
    test,
  })

  it("the record's real DOI wins", () => {
    expect(shownDoi({ doi: '10.1/a' }, live('pending', null))).toEqual({
      kind: 'real',
      doi: '10.1/a',
    })
  })

  it('pending from the record until the live status says otherwise', () => {
    expect(shownDoi({ doi: null, doiPending: true }, undefined)).toEqual({ kind: 'pending' })
    expect(shownDoi({ doi: null, doiPending: true }, live('registered', '10.1/b'))).toEqual({
      kind: 'real',
      doi: '10.1/b',
    })
    expect(shownDoi({ doi: null, doiPending: true }, live('registered', '10.1/t', true))).toEqual({
      kind: 'test',
      doi: '10.1/t',
    })
  })

  it('a refused DOI shows nothing', () => {
    expect(shownDoi({ doi: null, doiPending: true }, live('failed', null))).toBeNull()
    expect(shownDoi({ doi: null }, undefined)).toBeNull()
  })
})

describe('pollDelay', () => {
  it('backs off after two minutes, and again after ten', () => {
    expect(pollDelay(0)).toBe(3_000)
    expect(pollDelay(2 * 60_000)).toBe(10_000)
    expect(pollDelay(11 * 60_000)).toBe(30_000)
  })
})

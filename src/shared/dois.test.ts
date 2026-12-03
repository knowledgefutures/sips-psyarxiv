import { describe, expect, it } from 'vitest'

import { citationDoi, isRealDoi, pollDelay, shownDoi, sideBoxDoi } from './dois'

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

describe('sideBoxDoi', () => {
  const real = (doi: string) => ({ kind: 'real', doi }) as const
  const test = (doi: string) => ({ kind: 'test', doi }) as const
  const pending = { kind: 'pending' } as const

  it("the latest version's page shows the base", () => {
    expect(sideBoxDoi(true, real('10.1/x'), real('10.1/x_v2'))).toEqual({
      kind: 'doi',
      shown: real('10.1/x'),
    })
    expect(sideBoxDoi(true, test('10.1/x'), test('10.1/x_v2'))).toEqual({
      kind: 'doi',
      shown: test('10.1/x'),
    })
    expect(sideBoxDoi(true, pending, pending)).toEqual({ kind: 'doi', shown: pending })
  })

  it("without a base, or while it is on its way, the version's own", () => {
    expect(sideBoxDoi(true, null, real('10.1/osf.io/x_v3'))).toEqual({
      kind: 'doi',
      shown: real('10.1/osf.io/x_v3'),
    })
    expect(sideBoxDoi(true, pending, real('10.1/osf.io/x_v3'))).toEqual({
      kind: 'doi',
      shown: real('10.1/osf.io/x_v3'),
    })
    expect(sideBoxDoi(true, test('10.1/osf.io/x'), real('10.1/osf.io/x_v3'))).toEqual({
      kind: 'doi',
      shown: real('10.1/osf.io/x_v3'),
    })
    expect(sideBoxDoi(true, null, pending)).toEqual({ kind: 'doi', shown: pending })
    expect(sideBoxDoi(true, null, null)).toBeNull()
  })

  it('an older version or an earlier file points to the latest', () => {
    expect(sideBoxDoi(false, real('10.1/x'), real('10.1/x_v1'))).toEqual({
      kind: 'latest',
      own: true,
    })
    expect(sideBoxDoi(false, real('10.1/x'), null)).toEqual({ kind: 'latest', own: false })
  })
})

describe('citationDoi', () => {
  it('the latest version cites the base once it is real', () => {
    expect(citationDoi(true, '10.1/x', '10.1/x_v2')).toBe('10.1/x')
  })

  it("without a real base, or on an older version, the version's own", () => {
    expect(citationDoi(true, null, '10.1/osf.io/x_v2')).toBe('10.1/osf.io/x_v2')
    expect(citationDoi(false, '10.1/x', '10.1/x_v1')).toBe('10.1/x_v1')
    expect(citationDoi(false, '10.1/x', null)).toBeNull()
  })
})

describe('pollDelay', () => {
  it('backs off after two minutes, and again after ten', () => {
    expect(pollDelay(0)).toBe(3_000)
    expect(pollDelay(2 * 60_000)).toBe(10_000)
    expect(pollDelay(11 * 60_000)).toBe(30_000)
    expect(pollDelay(31 * 60_000)).toBe(false)
  })
})

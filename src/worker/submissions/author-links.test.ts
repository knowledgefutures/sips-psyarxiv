import { describe, expect, it } from 'vitest'

import { authorLinks } from './author-links'

const saver = { id: 'u1', email: 'Jane@uni.edu' }
const accounts = new Map([
  ['u1', 'jane@uni.edu'],
  ['u2', 'co@lab.org'],
])
const previous = [
  { email: 'jane@uni.edu', userId: 'u1' },
  { email: 'co@lab.org', userId: 'u2' },
]

describe('authorLinks', () => {
  it('keeps the submitter tied to their entry when its address is changed', () => {
    const out = authorLinks(
      [{ email: 'jane.personal@gmail.com', userId: 'u1' }],
      previous,
      saver,
      accounts,
    )
    expect(out).toEqual([{ userId: 'u1', email: 'jane@uni.edu' }])
  })

  it("keeps a co-author's account and address", () => {
    const out = authorLinks(
      [
        { email: 'jane@uni.edu', userId: 'u1' },
        { email: 'other@lab.org', userId: 'u2' },
      ],
      previous,
      saver,
      accounts,
    )
    expect(out[1]).toEqual({ userId: 'u2', email: 'co@lab.org' })
  })

  it('never ties an entry to an account the list did not have', () => {
    const out = authorLinks([{ email: 'x@y.org', userId: 'u9' }], previous, saver, accounts)
    expect(out).toEqual([{ userId: null, email: 'x@y.org' }])
  })

  it("ties a new entry with the saver's own address to them", () => {
    const out = authorLinks([{ email: ' JANE@uni.edu ' }], [], saver, accounts)
    expect(out).toEqual([{ userId: 'u1', email: 'jane@uni.edu' }])
  })

  it('ties an entry sent without its account by address, as pages loaded earlier do', () => {
    const out = authorLinks([{ email: 'co@lab.org' }], previous, saver, accounts)
    expect(out).toEqual([{ userId: 'u2', email: 'co@lab.org' }])
  })

  it('puts an account on one entry only, the one that kept it first', () => {
    const out = authorLinks(
      [{ email: 'jane@uni.edu' }, { email: 'anything@else.org', userId: 'u1' }],
      previous,
      saver,
      accounts,
    )
    expect(out).toEqual([
      { userId: null, email: 'jane@uni.edu' },
      { userId: 'u1', email: 'jane@uni.edu' },
    ])
  })

  it('leaves the submitter off when they removed their entry and typed another address', () => {
    const out = authorLinks(
      [{ email: 'jane.personal@gmail.com' }, { email: 'pi@uni.edu' }],
      previous,
      saver,
      accounts,
    )
    expect(out.map((o) => o.userId)).toEqual([null, null])
  })
})

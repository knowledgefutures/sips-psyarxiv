import { describe, expect, it } from 'vitest'

import { nameWords, orcidAffiliation, orcidName } from './people'

describe('orcidName', () => {
  it('prefers the published (credit) name', () => {
    expect(
      orcidName({
        name: {
          'given-names': { value: 'Josiah' },
          'family-name': { value: 'Carberry' },
          'credit-name': { value: 'J. S. Carberry' },
        },
      }),
    ).toBe('J. S. Carberry')
  })

  it('falls back to given and family names, or null', () => {
    expect(orcidName({ name: { 'given-names': { value: 'Josiah' }, 'family-name': null } })).toBe(
      'Josiah',
    )
    expect(orcidName(null)).toBeNull()
  })
})

describe('orcidAffiliation', () => {
  const job = (name: string, ended: boolean) => ({
    summaries: [
      {
        'employment-summary': {
          organization: { name },
          'end-date': ended ? { year: { value: '2020' } } : null,
        },
      },
    ],
  })

  it('takes the current employer over an earlier one listed first', () => {
    expect(
      orcidAffiliation({
        'affiliation-group': [job('Old University', true), job('Brown University', false)],
      }),
    ).toBe('Brown University')
  })

  it('takes the most recent when none is current, and null when there are none', () => {
    expect(orcidAffiliation({ 'affiliation-group': [job('Old University', true)] })).toBe(
      'Old University',
    )
    expect(orcidAffiliation({})).toBeNull()
  })
})

describe('nameWords', () => {
  it('drops short words and LIKE wildcards', () => {
    expect(nameWords('  J  Carb%erry  ')).toEqual(['Carberry'])
    expect(nameWords('a b c d e f')).toEqual([])
  })
})

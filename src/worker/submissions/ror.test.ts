import { describe, expect, it } from 'vitest'

import { prefixQuery, rank, toOrg } from './ror'

describe('ROR helpers', () => {
  it('turns what was typed into a prefix query', () => {
    expect(prefixQuery('University of Amst')).toBe('names.value:(university AND of AND amst*)')
    expect(prefixQuery('(a OR b):*')).toBe('names.value:(a AND or AND b*)')
    expect(prefixQuery('  ')).toBeNull()
  })

  it('ranks names that start with the text first', () => {
    expect(rank('University of Amsterdam', 'university of amst')).toBe(0)
    expect(rank('Amsterdam UMC Location University of Amsterdam', 'university of amst')).toBe(1)
    expect(rank('Institute of Physics', 'university of amst')).toBe(2)
  })

  it('reads the display name and country', () => {
    expect(
      toOrg({
        id: 'https://ror.org/04dkp9463',
        names: [
          { value: 'UvA', types: ['acronym'] },
          { value: 'University of Amsterdam', types: ['ror_display', 'label'] },
        ],
        locations: [{ geonames_details: { country_name: 'The Netherlands' } }],
      }),
    ).toEqual({
      id: 'https://ror.org/04dkp9463',
      name: 'University of Amsterdam',
      country: 'The Netherlands',
    })
  })
})

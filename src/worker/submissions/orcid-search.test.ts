import { describe, expect, it } from 'vitest'

import { orcidPeople, orcidQuery } from './orcid-search'

describe('orcidQuery', () => {
  it('asks for one record when an iD is pasted, in any form', () => {
    expect(orcidQuery('https://orcid.org/0000-0002-1825-0097')).toBe('orcid:0000-0002-1825-0097')
    expect(orcidQuery('0000 0002 1825 0097')).toBe('orcid:0000-0002-1825-0097')
    expect(orcidQuery('0000-0002-1825-0098')).toBeNull()
  })

  it('keeps the words of a name and drops search syntax', () => {
    expect(orcidQuery('Anna van der Berg')).toBe('Anna van der Berg')
    expect(orcidQuery(`O'Brien (UCL) AND -x:"y"`)).toBe("O'Brien UCL AND x y")
    expect(orcidQuery('ab')).toBeNull()
  })
})

describe('orcidPeople', () => {
  it('maps ORCID’s expanded search, never passing on emails', () => {
    const people = orcidPeople({
      'expanded-result': [
        {
          'orcid-id': '0000-0002-1825-0097',
          'given-names': ' Anna ',
          'family-names': 'van der Berg',
          'institution-name': ['UvA', 'UvA', 'VU', 'Leiden', 'Utrecht'],
          // @ts-expect-error ORCID sends public emails too; they must not come through
          email: ['anna@example.org'],
        },
        { 'orcid-id': '0000-0001-5109-3700', 'given-names': 'Plato', 'family-names': null },
        { 'orcid-id': '0000-0002-7183-4569', 'given-names': null, 'family-names': null },
        { 'orcid-id': 'not an id', 'given-names': 'X', 'family-names': 'Y' },
        { 'orcid-id': '0000-0002-1825-0097', 'given-names': 'Dup', 'family-names': 'Dup' },
      ],
    })
    expect(people).toEqual([
      {
        orcid: '0000-0002-1825-0097',
        givenName: 'Anna',
        familyName: 'van der Berg',
        institutions: ['UvA', 'VU', 'Leiden'],
      },
      // Given names alone are a single name, which Crossref takes as the family name.
      { orcid: '0000-0001-5109-3700', givenName: null, familyName: 'Plato', institutions: [] },
      { orcid: '0000-0002-7183-4569', givenName: null, familyName: null, institutions: [] },
    ])
  })

  it('is empty when ORCID finds no one', () => {
    expect(orcidPeople({ 'expanded-result': null })).toEqual([])
  })
})

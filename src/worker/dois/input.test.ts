// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { depositInput, splitName, type VersionRecord } from './input'

const record = (over: Partial<VersionRecord> = {}): VersionRecord => ({
  preprintId: 'abc23',
  version: 3,
  title: '  Fear & loathing in labs ',
  abstract: 'First paragraph,\r\nstill first.\r\n\r\n\r\n  Second.  \n',
  postedAt: '2026-11-19 14:03:00',
  language: 'en',
  licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
  publicationDoi: '10.1037/abc0000123',
  authors: [
    {
      name: 'Ada King Lovelace',
      orcid: '0000-0002-1825-0097',
      orcidVerified: true,
      affiliation: ' Analytical Engine Co ',
      affiliationRor: null,
    },
    {
      name: 'Plato',
      orcid: 'https://orcid.org/0000-0001-5109-3700',
      orcidVerified: false,
      affiliation: null,
      affiliationRor: null,
    },
    {
      name: 'Bad Orcid',
      orcid: '1234',
      orcidVerified: true,
      affiliation: '',
      affiliationRor: null,
    },
  ],
  earlierDois: ['10.31234/osf.io/abc23', '10.21428/k7f2m9qxa3'],
  workDoi: null,
  ...over,
})

describe('depositInput', () => {
  const input = depositInput(record(), 'https://next.psyarxiv.org/')

  it("points the DOI at the version's own page", () => {
    expect(input.url).toBe('https://next.psyarxiv.org/preprint/abc23/v3')
  })

  it('carries no DOI: Doily mints it', () => {
    expect('doi' in input).toBe(false)
  })

  it('numbers the item as OSF did, and sends the version for version_info', () => {
    expect(input.itemNumber).toBe('abc23_v3')
    expect(input.version).toBe('3')
  })

  it('has the title, the posted date and PsyArXiv as the group', () => {
    expect(input.title).toBe('Fear & loathing in labs')
    expect(input.postedDate).toBe('2026-11-19')
    expect(input.groupTitle).toBe('PsyArXiv')
    expect(input.language).toBe('en')
  })

  it('keeps paragraphs, separated by one blank line', () => {
    expect(input.abstract).toBe('First paragraph,\nstill first.\n\nSecond.')
  })

  it('splits names and keeps ORCIDs, authenticated only when signed in with', () => {
    expect(input.contributors).toEqual([
      {
        kind: 'person',
        givenName: 'Ada King',
        familyName: 'Lovelace',
        orcid: '0000-0002-1825-0097',
        orcidAuthenticated: true,
        affiliations: ['Analytical Engine Co'],
        role: 'author',
      },
      { kind: 'person', familyName: 'Plato', orcid: '0000-0001-5109-3700', role: 'author' },
      // A malformed ORCID would get the whole deposit refused: dropped, and with it the flag.
      { kind: 'person', givenName: 'Bad', familyName: 'Orcid', role: 'author' },
    ])
  })

  it("sends an affiliation's ROR id with its name (#39)", () => {
    const author = (affiliation: string | null, affiliationRor: string | null) => ({
      name: 'Ada Lovelace',
      orcid: null,
      orcidVerified: false,
      affiliation,
      affiliationRor,
    })
    const withRor = depositInput(
      record({
        authors: [
          author(' Analytical Engine Co ', 'https://ror.org/04dkp9463'),
          author('Bare Id University', '02mhbdp94'),
          // A malformed id would get the whole deposit refused: the name goes alone.
          author('Typo Institute', 'https://ror.org/nope'),
          // No name to go with it: nothing.
          author(null, 'https://ror.org/04dkp9463'),
        ],
      }),
      'https://x.org',
    )
    expect(withRor.contributors.map((c) => c.affiliations)).toEqual([
      [{ name: 'Analytical Engine Co', idType: 'ror', id: 'https://ror.org/04dkp9463' }],
      [{ name: 'Bare Id University', idType: 'ror', id: 'https://ror.org/02mhbdp94' }],
      ['Typo Institute'],
      undefined,
    ])
  })

  it('dates the licence from the posting', () => {
    expect(input.license).toEqual({
      url: 'https://creativecommons.org/licenses/by/4.0/',
      startDate: '2026-11-19',
    })
  })

  it('is a version of every earlier version, and a preprint of the article', () => {
    expect(input.relations).toEqual([
      {
        relationshipType: 'isVersionOf',
        identifierType: 'doi',
        identifier: '10.31234/osf.io/abc23',
      },
      { relationshipType: 'isVersionOf', identifierType: 'doi', identifier: '10.21428/k7f2m9qxa3' },
      { relationshipType: 'isPreprintOf', identifierType: 'doi', identifier: '10.1037/abc0000123' },
    ])
  })

  it('names the work too when versions sit under one', () => {
    const child = depositInput(
      record({ workDoi: '10.21428/w0rk', earlierDois: [], publicationDoi: null }),
      'https://x.org',
    )
    expect(child.relations).toEqual([
      { relationshipType: 'isVersionOf', identifierType: 'doi', identifier: '10.21428/w0rk' },
    ])
  })

  it('leaves out what is empty or malformed', () => {
    const bare = depositInput(
      record({
        version: 1,
        abstract: ' \n\n ',
        language: 'eng',
        licenseUrl: null,
        publicationDoi: 'not a doi',
        earlierDois: [],
      }),
      'https://x.org',
    )
    expect(bare).not.toHaveProperty('abstract')
    expect(bare).not.toHaveProperty('language')
    expect(bare).not.toHaveProperty('license')
    expect(bare).not.toHaveProperty('relations')
  })
})

describe('splitName', () => {
  it('takes the last word as the family name', () => {
    expect(splitName('Jane Q. Smith')).toEqual({ given: 'Jane Q.', family: 'Smith' })
    expect(splitName(' Plato ')).toEqual({ given: null, family: 'Plato' })
  })
})

import { describe, expect, it } from 'vitest'

import { authorProblems, foundFields, fromFullName, parseAuthorLines } from './AuthorsStep'
import { fromCatalog, fromOrcid, mergeFound } from './FindAuthor'

const names = (text: string) =>
  parseAuthorLines(text)
    .map(fromFullName)
    .map((a) => [a.givenName, a.familyName, a.splitFrom ?? null])

describe('pasted names', () => {
  it('takes a quoted or tabbed "Family, Given" as given', () => {
    expect(
      names(
        [
          '"van der Berg, Anna", anna@x.org',
          'de la Cruz, José\tjose@x.org\tUniversity of Manila',
          '"King, Martin Luther, Jr.", mlk@x.org',
        ].join('\n'),
      ),
    ).toEqual([
      ['Anna', 'van der Berg', null],
      ['José', 'de la Cruz', null],
      ['Martin Luther', 'King Jr.', null],
    ])
  })

  it('splits "Given Family" around particles and suffixes, and says it guessed', () => {
    expect(
      names(
        [
          'Anna van der Berg, anna@x.org',
          'Ludwig van Beethoven\tludwig@x.org',
          'Martin Luther King Jr., mlk@x.org',
          'Jane Q. Smith, jane@x.org',
        ].join('\n'),
      ),
    ).toEqual([
      ['Anna', 'van der Berg', 'Anna van der Berg'],
      ['Ludwig', 'van Beethoven', 'Ludwig van Beethoven'],
      ['Martin Luther', 'King Jr.', 'Martin Luther King Jr.'],
      ['Jane Q.', 'Smith', 'Jane Q. Smith'],
    ])
  })

  it('drops a pasted ORCID iD, keeping the affiliation', () => {
    const [a] = parseAuthorLines('Jane Smith, jane@x.org, 0000-0002-1825-0097, Uni X')
    expect([a?.orcid, a?.affiliation]).toEqual([null, 'Uni X'])
  })

  it('puts a single name in the family name, with nothing to check', () => {
    expect(names('Plato, plato@x.org')).toEqual([['', 'Plato', null]])
  })

  it('keeps names already given in two parts', () => {
    const a = fromFullName({
      name: 'x',
      givenName: 'Wei',
      familyName: 'Wang',
      email: null,
      orcid: null,
      affiliation: null,
    })
    expect([a.givenName, a.familyName, a.splitFrom]).toEqual(['Wei', 'Wang', undefined])
  })
})

describe('an entry whose fields are all empty', () => {
  const empty = { name: '', email: null, orcid: null, affiliation: null }
  const other = { ...empty, familyName: 'Smith' }

  it('is dropped on save, unless it is tied to an account', () => {
    expect(authorProblems([other, empty])).toEqual([])
    expect(authorProblems([other, { ...empty, userId: 'u1', emailOnFile: true }])).toEqual([
      'Author 2 needs a family name.',
    ])
  })
})

describe('search results', () => {
  const orcid = {
    orcid: '0000-0002-1825-0097',
    givenName: 'Anna',
    familyName: 'van der Berg',
    institutions: ['University of Amsterdam'],
  }

  it('maps an ORCID person without an affiliation until the record is read', () => {
    expect(fromOrcid(orcid)).toEqual({
      source: 'orcid',
      givenName: 'Anna',
      familyName: 'van der Berg',
      orcid: '0000-0002-1825-0097',
      affiliation: null,
      institutions: ['University of Amsterdam'],
    })
  })

  it('uses a catalog person’s stored names, or splits the full name for checking', () => {
    expect(
      fromCatalog({
        name: 'Anna van der Berg',
        givenName: 'Anna',
        familyName: 'van der Berg',
        orcid: null,
        affiliation: 'UvA',
      }),
    ).toMatchObject({ givenName: 'Anna', familyName: 'van der Berg', affiliation: 'UvA' })
    const split = fromCatalog({ name: 'Anna van der Berg', orcid: null, affiliation: null })
    expect(split).toMatchObject({
      givenName: 'Anna',
      familyName: 'van der Berg',
      split: 'Anna van der Berg',
    })
  })

  it('lists a person once, taking ORCID’s names for a catalog entry without them', () => {
    const here = fromCatalog({ name: 'A. van der Berg', orcid: orcid.orcid, affiliation: 'UvA' })
    const other = fromOrcid({ ...orcid, orcid: '0000-0001-5109-3700', givenName: 'Bea' })
    const merged = mergeFound([here], [fromOrcid(orcid), other])
    expect(merged.map((f) => [f.source, f.givenName, f.familyName, f.affiliation])).toEqual([
      ['psyarxiv', 'Anna', 'van der Berg', 'UvA'],
      ['orcid', 'Bea', 'van der Berg', null],
    ])
    expect(merged[0]!.split).toBeUndefined()
  })
})

describe('picking a person for a row', () => {
  const row = {
    name: 'A. Smith',
    givenName: 'A.',
    familyName: 'Smith',
    email: 'a@x.org',
    orcid: null,
    affiliation: 'University of Amsterdam',
    affiliationRor: 'https://ror.org/04dkp9463',
  }
  const found = (affiliation: string | null) => ({
    source: 'psyarxiv' as const,
    givenName: 'Anna',
    familyName: 'Smith',
    orcid: '0000-0002-1825-0097',
    affiliation,
    institutions: [],
  })

  it("doesn't take the picked person's ORCID iD", () => {
    expect(foundFields(found(null), row).orcid).toBeNull()
  })

  it('drops the ROR id when the affiliation changes, and keeps the email', () => {
    expect(foundFields(found('Leiden University'), row)).toMatchObject({
      givenName: 'Anna',
      email: 'a@x.org',
      affiliation: 'Leiden University',
      affiliationRor: null,
    })
  })

  it('keeps the ROR id when the affiliation stays the same or none comes with the pick', () => {
    for (const f of [found(' University of Amsterdam '), found(null)]) {
      expect(foundFields(f, row)).toMatchObject({
        affiliation: 'University of Amsterdam',
        affiliationRor: 'https://ror.org/04dkp9463',
      })
    }
  })
})

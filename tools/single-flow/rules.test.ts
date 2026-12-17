// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { decode, merge, nameClass, ours, pair, theirs, type Theirs } from './rules'

const mine = (over: Record<string, unknown> = {}) =>
  ours({
    position: 0,
    name: 'Jeremy K. Miller',
    given_name: 'Jeremy K.',
    family_name: 'Miller PhD',
    orcid: null,
    affiliation: 'Willamette University',
    affiliation_ror: null,
    ...over,
  })

const crossref = (over: Partial<Theirs> = {}): Theirs => ({
  given: 'Jeremy K.',
  family: 'Miller',
  suffix: 'PhD',
  orcid: '0000-0003-4409-7660',
  authenticated: true,
  affiliations: [],
  ...over,
})

describe('merge', () => {
  it('takes Crossref’s name, with the degree as the suffix, and its authenticated ORCID', () => {
    const { entry, nameKept } = merge(mine(), crossref())
    expect(nameKept).toBeNull()
    expect(entry).toMatchObject({
      name: 'Jeremy K. Miller',
      givenName: 'Jeremy K.',
      familyName: 'Miller',
      suffix: 'PhD',
      orcid: '0000-0003-4409-7660',
      orcidAuthenticated: true,
    })
  })

  it('keeps our affiliation when Crossref has none, and takes Crossref’s with its ROR id', () => {
    expect(merge(mine(), crossref()).entry.affiliation).toBe('Willamette University')
    const { entry } = merge(
      mine(),
      crossref({
        affiliations: [
          { name: 'University of Oregon', ror: 'https://ror.org/0293rh119', idType: 'ror' },
          { name: 'Center for Open Science', ror: null, idType: null },
        ],
      }),
    )
    expect(entry).toMatchObject({
      affiliation: 'University of Oregon',
      affiliationRor: 'https://ror.org/0293rh119',
      moreAffiliations: JSON.stringify([{ name: 'Center for Open Science' }]),
    })
  })

  it('keeps our ORCID when Crossref has none', () => {
    const { entry } = merge(mine({ orcid: '0000-0002-1825-0097' }), crossref({ orcid: null }))
    expect(entry).toMatchObject({ orcid: '0000-0002-1825-0097', orcidAuthenticated: false })
  })

  it('keeps our name where the family name is another one: a name change', () => {
    const { entry, nameKept } = merge(
      mine({ name: 'Naomi Hoffmann', given_name: 'Naomi', family_name: 'Hoffmann' }),
      crossref({ given: 'Naomi', family: 'Kakoschke', suffix: null }),
    )
    expect(nameKept).toBe('other_family')
    expect(entry).toMatchObject({ name: 'Naomi Hoffmann', familyName: 'Hoffmann', suffix: null })
  })

  it('keeps ours for another given initial, an Anonymous, or case alone', () => {
    const price = mine({ name: 'Adrian L Price', given_name: 'Adrian L', family_name: 'Price' })
    expect(merge(price, crossref({ given: 'Stephanie', family: 'Price' })).nameKept).toBe(
      'other_given',
    )
    expect(merge(price, crossref({ given: 'Anonymous', family: 'Anonymous' })).nameKept).toBe(
      'crossref_unusable',
    )
    const eitam = mine({ name: 'Baruch Eitam', given_name: 'Baruch', family_name: 'Eitam' })
    const kept = merge(eitam, crossref({ given: 'baruch', family: 'eitam', suffix: null }))
    expect(kept.nameKept).toBe('trivial')
    expect(kept.entry.name).toBe('Baruch Eitam')
  })

  it('takes a fuller given name and a cleaner family name', () => {
    const neon = mine({ name: 'Neon Brooks', given_name: 'Neon', family_name: 'Brooks' })
    expect(
      merge(neon, crossref({ given: 'Neon Blue', family: 'Brooks', suffix: null })).entry.name,
    ).toBe('Neon Blue Brooks')
    const molleman = mine({
      name: 'Eric Molleman',
      given_name: 'Eric',
      family_name: 'Molleman 19/07/2014',
    })
    expect(
      merge(molleman, crossref({ given: 'Eric', family: 'Molleman', suffix: null })).entry
        .familyName,
    ).toBe('Molleman')
  })
})

describe('reading Crossref’s record', () => {
  it('decodes entities and reads ROR ids', () => {
    expect(decode('Memory &amp; Attention &#39;Lab&#x27;')).toBe("Memory & Attention 'Lab'")
    const { people, organizations } = theirs({
      contributors: [
        {
          kind: 'person',
          givenName: 'Georgia',
          familyName: 'Carter',
          orcid: 'https://orcid.org/0000-0003-4770-4905',
          affiliations: [
            { name: 'University of Edinburgh', idType: 'ror', id: 'https://ror.org/01nrxwf90' },
          ],
          role: 'author',
        },
        { kind: 'organization', name: 'A Lab', role: 'author' },
      ],
    })
    expect(organizations).toBe(1)
    expect(people[0]).toMatchObject({
      orcid: '0000-0003-4770-4905',
      affiliations: [{ name: 'University of Edinburgh', ror: 'https://ror.org/01nrxwf90' }],
    })
  })
})

describe('pairing and classes', () => {
  it('pairs by family name whatever the order', () => {
    const a = [
      { given: 'Ada', family: 'Lovelace' },
      { given: 'Grace', family: 'Hopper' },
    ]
    const c = [
      { given: 'Grace', family: 'Hopper' },
      { given: 'Ada', family: 'Lovelace' },
      { given: 'Alan', family: 'Turing' },
    ]
    const p = pair(a, c)
    expect(p.pairs.map(([x, y]) => [x.family, y.family])).toEqual([
      ['Lovelace', 'Lovelace'],
      ['Hopper', 'Hopper'],
    ])
    expect(p.theirs).toEqual([{ given: 'Alan', family: 'Turing' }])
  })

  it('names each kind of difference', () => {
    expect(
      nameClass({ given: 'Richie L.', family: 'Lenne' }, { given: 'Richie L', family: 'Lenne' }),
    ).toBe('case_accents_punctuation')
    expect(
      nameClass(
        { given: 'Jeremy K.', family: 'Miller PhD' },
        { given: 'Jeremy K.', family: 'Miller' },
      ),
    ).toBe('degree_or_suffix')
    expect(
      nameClass(
        { given: 'David Skylan', family: 'Chester' },
        { given: 'David', family: 'Chester' },
      ),
    ).toBe('initials')
    expect(
      nameClass({ given: 'Naomi', family: 'Hoffmann' }, { given: 'Naomi', family: 'Kakoschke' }),
    ).toBe('different_person')
  })
})

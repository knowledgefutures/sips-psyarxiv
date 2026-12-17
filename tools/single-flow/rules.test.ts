// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { decode, merge, nameClass, ours, pair, theirs, unguessed, type Theirs } from './rules'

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

describe('merge: frozen as Crossref has it', () => {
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

  it('takes Crossref’s affiliations with their ROR ids, or none: ours came from OSF profiles', () => {
    expect(merge(mine(), crossref()).entry.affiliation).toBeNull()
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

  it('keeps our ORCID only when verified here', () => {
    const typed = merge(mine({ orcid: '0000-0002-1825-0097' }), crossref({ orcid: null }))
    expect(typed.entry.orcid).toBeNull()
    const verified = merge(
      mine({ orcid: '0000-0002-1825-0097', orcid_verified: 1 }),
      crossref({ orcid: null }),
    )
    expect(verified.entry.orcid).toBe('0000-0002-1825-0097')
  })

  it('takes the name as published where the family name is another one, and says so', () => {
    const { entry, otherFamily } = merge(
      mine({ name: 'Naomi Hoffmann', given_name: 'Naomi', family_name: 'Hoffmann' }),
      crossref({ given: 'Naomi', family: 'Kakoschke', suffix: null }),
    )
    expect(otherFamily).toBe(true)
    expect(entry).toMatchObject({ name: 'Naomi Kakoschke', familyName: 'Kakoschke' })
  })

  it('keeps ours for an Anonymous, a missing family name, or case alone', () => {
    const price = mine({ name: 'Adrian L Price', given_name: 'Adrian L', family_name: 'Price' })
    expect(merge(price, crossref({ given: 'Anonymous', family: 'Anonymous' })).nameKept).toBe(
      'crossref_unusable',
    )
    expect(merge(price, crossref({ given: 'Adrian', family: '' })).entry.name).toBe(
      'Adrian L Price',
    )
    expect(merge(price, crossref({ given: '', family: 'Adrian' })).entry.name).toBe(
      'Adrian L Price',
    )
    expect(merge(price, crossref({ given: '', family: 'Anonymousa' })).nameKept).toBe(
      'crossref_unusable',
    )
    const yang = mine({ name: 'Guochun Yang', given_name: 'Guochun', family_name: 'Yang' })
    expect(
      merge(yang, crossref({ given: 'Yang', family: 'Guochun', suffix: null })).entry.name,
    ).toBe('Guochun Yang')
    const eitam = mine({ name: 'Baruch Eitam', given_name: 'Baruch', family_name: 'Eitam' })
    const kept = merge(eitam, crossref({ given: 'baruch', family: 'eitam', suffix: null }))
    expect(kept.nameKept).toBe('trivial')
    expect(kept.entry.name).toBe('Baruch Eitam')
  })

  it('an entry with nothing at Crossref keeps its name and loses what the import guessed', () => {
    expect(unguessed(mine({ orcid: '0000-0002-1825-0097' }))).toMatchObject({
      name: 'Jeremy K. Miller',
      affiliation: null,
      orcid: null,
    })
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
  it('never swaps two people: unique matches first, the rest in order only with the same initial', () => {
    const p = pair(
      [
        { given: 'Anna', family: 'Brown' },
        { given: 'Carl', family: 'Davis' },
      ],
      [
        { given: 'Carl', family: 'Davis' },
        { given: 'Anna', family: 'Browne' },
      ],
    )
    expect(p.pairs.map(([a, c]) => `${a.given}>${c.given}`).sort()).toEqual([
      'Anna>Anna',
      'Carl>Carl',
    ])
  })

  it('reads past titles for the initial, and leaves unlike leftovers unpaired', () => {
    const p = pair(
      [
        { given: 'Dr. John', family: 'Smith' },
        { given: 'Mary', family: 'Jones' },
      ],
      [
        { given: 'Mary', family: 'Jones' },
        { given: 'John', family: 'Smith' },
      ],
    )
    expect(p.pairs.map(([a, c]) => `${a.family}>${c.family}`).sort()).toEqual([
      'Jones>Jones',
      'Smith>Smith',
    ])
    const q = pair(
      [{ given: 'Yeow Ai', family: 'Tong' }],
      [{ given: 'Nur Hani', family: 'Zainal' }],
    )
    expect(q.pairs).toEqual([])
  })

  it('pairs a fuller given name, and an entry with no given name on a shared word', () => {
    const p = pair(
      [
        { given: 'Melissa', family: 'Larsen' },
        { given: 'Yinqing', family: 'Zheng' },
      ],
      [
        { given: 'Kit Melissa', family: 'Larsen' },
        { given: '', family: 'Yinqing' },
      ],
    )
    expect(p.pairs).toHaveLength(2)
    const q = pair(
      [{ given: 'Adrian L', family: 'Price' }],
      [{ given: 'Stephanie', family: 'Price' }],
    )
    expect(q.pairs).toEqual([])
  })

  it('does not pair on a particle alone', () => {
    const p = pair(
      [
        { given: 'Ana', family: 'de Souza' },
        { given: 'Bo', family: 'Li' },
      ],
      [
        { given: 'Ana', family: 'de Lima' },
        { given: 'Bo', family: 'Li' },
      ],
    )
    // Bo Li pairs by name; Ana is left over on both sides with the same initial: a name change.
    expect(p.pairs).toHaveLength(2)
    expect(
      nameClass({ given: 'Ana', family: 'de Souza' }, { given: 'Ana', family: 'de Lima' }),
    ).not.toBe('family_spelling')
  })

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

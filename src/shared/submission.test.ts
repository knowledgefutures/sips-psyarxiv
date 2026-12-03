import { describe, expect, it } from 'vitest'

import { authorProblems, moveItem, parseAuthorLines } from '~/components/submit/AuthorsStep'

import {
  CC0_LICENSE_ID,
  correspondingIndex,
  MAX_SUBJECTS,
  missingRequirements,
  subjectSaveProblem,
  type SubmissionDraft,
} from './submission'

describe('subjectSaveProblem', () => {
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `s${i}`)
  const offered = new Set(ids(MAX_SUBJECTS + 5))
  const over = MAX_SUBJECTS + 3

  it('lets an imported list over the limit shrink one at a time', () => {
    for (let n = over; n > MAX_SUBJECTS; n--) {
      expect(subjectSaveProblem(ids(n), ids(n - 1), offered)).toBeNull()
    }
  })

  it('never lets a list grow, or stay, past the limit', () => {
    const atMost = new RegExp(`at most ${MAX_SUBJECTS}`)
    expect(subjectSaveProblem(ids(MAX_SUBJECTS), ids(MAX_SUBJECTS + 1), offered)).toMatch(atMost)
    expect(subjectSaveProblem(ids(over), ids(over), offered)).toMatch(atMost)
  })

  it('keeps a subject no longer offered until it is removed, but never adds one', () => {
    const old = ['retired', ...ids(3)]
    expect(subjectSaveProblem(old, ['retired', 's0'], offered)).toBeNull()
    expect(subjectSaveProblem(ids(2), [...ids(2), 'retired'], offered)).toMatch(/not offered/)
  })
})

const complete: SubmissionDraft = {
  title: 'A title',
  abstract: 'An abstract. '.repeat(20),
  fileHash: 'abc',
  licenseId: 'cc-by',
  hasCoi: false,
  coiStatement: null,
  dataStatus: 'no',
  dataLinks: [],
  preregStatus: 'not_applicable',
  preregLinks: [],
  materialsStatus: 'not_applicable',
  materialsLinks: [],
  authorCount: 1,
  authorsWithoutEmail: 0,
  subjectCount: 2,
  submitterHasOrcid: true,
}

const keys = (d: Partial<SubmissionDraft>) =>
  missingRequirements({ ...complete, ...d }).map((m) => m.key)

describe('missingRequirements', () => {
  it('passes a complete submission', () => {
    expect(keys({})).toEqual([])
  })

  it('asks for an abstract of at least 200 characters', () => {
    expect(keys({ abstract: '' })).toEqual(['abstract'])
    expect(keys({ abstract: 'Too short.' })).toEqual(['abstract_short'])
    expect(keys({ abstract: 'x'.repeat(200) })).toEqual([])
  })

  it('keeps a CC0 preprint CC0 in later versions', () => {
    const CC_BY = '563c1cf88c5e4a3877f9e96a'
    expect(keys({ previousLicenseId: CC_BY, licenseId: CC0_LICENSE_ID })).toEqual([])
    expect(keys({ previousLicenseId: CC0_LICENSE_ID, licenseId: CC_BY })).toEqual([
      'license_narrower',
    ])
    expect(keys({ previousLicenseId: CC0_LICENSE_ID, licenseId: CC0_LICENSE_ID })).toEqual([])
  })

  it('requires an ORCID on the submitter', () => {
    expect(keys({ submitterHasOrcid: false })).toEqual(['orcid'])
  })

  it('treats an unanswered conflict-of-interest question as missing — no default', () => {
    expect(keys({ hasCoi: null })).toEqual(['coi'])
    expect(keys({ hasCoi: true })).toEqual(['coi_statement'])
    expect(keys({ hasCoi: true, coiStatement: 'Consulting for X' })).toEqual([])
  })

  it('needs links when data or materials are said to be available', () => {
    expect(keys({ dataStatus: 'available' })).toEqual(['data_links'])
    expect(keys({ materialsStatus: 'available' })).toEqual(['materials_links'])
    expect(keys({ dataStatus: null, preregStatus: null, materialsStatus: null })).toEqual([
      'data',
      'prereg',
      'materials',
    ])
  })

  it("requires every author's email", () => {
    expect(keys({ authorsWithoutEmail: 1 })).toEqual(['author_emails'])
    expect(missingRequirements({ ...complete, authorsWithoutEmail: 1 })[0]?.label).toBe(
      'Add the missing author email address',
    )
    expect(missingRequirements({ ...complete, authorsWithoutEmail: 3 })[0]?.label).toBe(
      'Add the 3 missing author email addresses',
    )
  })

  it('takes the marked corresponding author, else the first', () => {
    expect(correspondingIndex([{}, { corresponding: true }, {}])).toBe(1)
    expect(correspondingIndex([{ corresponding: false }, {}])).toBe(0)
    expect(correspondingIndex([])).toBe(0)
  })

  it('bounds subjects', () => {
    expect(keys({ subjectCount: 0 })).toEqual(['subjects'])
    expect(keys({ subjectCount: MAX_SUBJECTS })).toEqual([])
    expect(keys({ subjectCount: MAX_SUBJECTS + 1 })).toEqual(['subjects_max'])
  })
})

describe('parseAuthorLines', () => {
  it('keeps an affiliation that has commas in it whole', () => {
    const [a] = parseAuthorLines(
      'Ada Test, ada@example.com, Department of Psychology, University of Amsterdam',
    )
    expect(a!.affiliation).toBe('Department of Psychology, University of Amsterdam')
  })

  it('reads comma and tab lines in any column order after the name, skipping a header', () => {
    const out = parseAuthorLines(
      [
        'Name,Email,ORCID,Affiliation',
        'Jane Smith, jane@uni.edu, 0000-0002-1825-0097, University of Somewhere',
        'Raj Patel\tUniversity of Elsewhere\traj@inst.org',
        '"Lee, Ann", ann@x.org',
        '',
      ].join('\n'),
    )
    expect(out).toEqual([
      {
        name: 'Jane Smith',
        email: 'jane@uni.edu',
        orcid: null,
        affiliation: 'University of Somewhere',
      },
      {
        name: 'Raj Patel',
        email: 'raj@inst.org',
        orcid: null,
        affiliation: 'University of Elsewhere',
      },
      { name: 'Lee, Ann', email: 'ann@x.org', orcid: null, affiliation: '' },
    ])
  })
})

describe('authorProblems', () => {
  const a = (familyName: string, email = '', orcid = '') => ({
    name: '',
    givenName: '',
    familyName,
    email,
    orcid,
    affiliation: '',
  })

  it('ignores empty rows and a missing email, which the Review step asks for', () => {
    expect(authorProblems([a('Smith'), a('')])).toEqual([])
  })

  it('names the author and what each needs', () => {
    expect(
      authorProblems([a('Smith', 'jane@'), a('', 'raj@inst.org'), a('Lee', '', '1234')]),
    ).toEqual(['Author 1 needs a valid email address.', 'Author 2 needs a family name.'])
  })

  it('needs at least one author', () => {
    expect(authorProblems([a('')])).toEqual(['List at least one author.'])
  })
})

describe('moveItem', () => {
  it('moves an item to any position', () => {
    expect(moveItem(['a', 'b', 'c', 'd'], 3, 0)).toEqual(['d', 'a', 'b', 'c'])
    expect(moveItem(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd'])
    expect(moveItem(['a', 'b'], 0, 9)).toEqual(['b', 'a'])
  })
})

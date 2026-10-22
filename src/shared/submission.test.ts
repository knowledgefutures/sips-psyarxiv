import { describe, expect, it } from 'vitest'

import { parseAuthorLines } from '~/components/submit/AuthorsStep'

import { missingRequirements, type SubmissionDraft } from './submission'

const complete: SubmissionDraft = {
  title: 'A title',
  abstract: 'An abstract',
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
  subjectCount: 2,
  submitterHasOrcid: true,
}

const keys = (d: Partial<SubmissionDraft>) =>
  missingRequirements({ ...complete, ...d }).map((m) => m.key)

describe('missingRequirements', () => {
  it('passes a complete submission', () => {
    expect(keys({})).toEqual([])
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

  it('bounds subjects', () => {
    expect(keys({ subjectCount: 0 })).toEqual(['subjects'])
    expect(keys({ subjectCount: 6 })).toEqual(['subjects_max'])
  })
})

describe('parseAuthorLines', () => {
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
        orcid: '0000-0002-1825-0097',
        affiliation: 'University of Somewhere',
      },
      {
        name: 'Raj Patel',
        email: 'raj@inst.org',
        orcid: '',
        affiliation: 'University of Elsewhere',
      },
      { name: 'Lee, Ann', email: 'ann@x.org', orcid: '', affiliation: '' },
    ])
  })
})

import { describe, expect, it } from 'vitest'

import { crossrefXml } from './crossref'
import { versionDoi } from './publish'

describe('crossrefXml', () => {
  const xml = crossrefXml({
    doi: versionDoi('abc23', 2),
    url: 'https://next.psyarxiv.org/preprint/abc23',
    title: 'Fear & loathing <in> labs',
    abstract: 'First paragraph.\n\nSecond.',
    postedAt: new Date('2026-10-16T12:00:00Z'),
    authors: [
      {
        name: 'Ada Lovelace',
        orcid: '0000-0002-1825-0097',
        affiliation: 'Analytical Engine Co',
        affiliationRor: 'https://ror.org/04dkp9463',
      },
      { name: 'Plato', orcid: null, affiliation: null },
    ],
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    previousDoi: '10.31234/osf.io/abc23_v1',
    publicationDoi: null,
    batchId: 'psyarxiv-test',
  })

  it('uses versioned DOIs', () => {
    expect(xml).toContain('<doi>10.31234/osf.io/abc23_v2</doi>')
    expect(xml).toContain(
      'relationship-type="isVersionOf" identifier-type="doi">10.31234/osf.io/abc23_v1<',
    )
  })

  it('escapes text and splits names', () => {
    expect(xml).toContain('<title>Fear &amp; loathing &lt;in&gt; labs</title>')
    expect(xml).toContain('<given_name>Ada</given_name>')
    expect(xml).toContain('<surname>Plato</surname>')
    expect(xml).toContain('https://orcid.org/0000-0002-1825-0097')
  })

  it("sends an affiliation's ROR id with its name (#39)", () => {
    expect(xml).toContain(
      '<institution_name>Analytical Engine Co</institution_name><institution_id type="ror">https://ror.org/04dkp9463</institution_id>',
    )
  })

  it('writes the abstract as JATS paragraphs and the licence', () => {
    expect(xml).toContain('<jats:p>Second.</jats:p>')
    expect(xml).toContain(
      '<ai:license_ref applies_to="vor">https://creativecommons.org/licenses/by/4.0/</ai:license_ref>',
    )
  })
})

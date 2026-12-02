import { describe, expect, it } from 'vitest'

import { meansNoAffiliation } from './AffiliationField'

describe('words for no affiliation', () => {
  it('catches what people type for none', () => {
    for (const v of ['none', 'None', 'NA', 'n/a', 'N.A.', '-', ' none ', 'not applicable'])
      expect(meansNoAffiliation(v)).toBe(true)
  })
  it('leaves real affiliations alone', () => {
    for (const v of ['Nanyang Technological University', 'Independent researcher', 'NASA', ''])
      expect(meansNoAffiliation(v)).toBe(false)
  })
})

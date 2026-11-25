import { describe, expect, it } from 'vitest'

import { shareUrl } from './CiteShare'

const origin = 'https://next.psyarxiv.org'

describe('shareUrl', () => {
  it('prefers the base DOI, which resolves to the latest version', () => {
    expect(
      shareUrl({ id: 'abc12', doi: '10.31234/osf.io/abc12_v2', baseDoi: '10.31234/abc12' }, origin),
    ).toBe('https://doi.org/10.31234/abc12')
  })
  it("falls back to the version's DOI", () => {
    expect(shareUrl({ id: 'abc12', doi: '10.31234/osf.io/abc12_v2', baseDoi: null }, origin)).toBe(
      'https://doi.org/10.31234/osf.io/abc12_v2',
    )
  })
  it('uses the page when there is no DOI', () => {
    expect(shareUrl({ id: 'abc12', doi: null }, origin)).toBe(
      'https://next.psyarxiv.org/preprint/abc12',
    )
  })
})

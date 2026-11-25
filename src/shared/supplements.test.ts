import { describe, expect, it } from 'vitest'

import { readSupplements } from './supplements'

describe('readSupplements', () => {
  it('reads a stored list', () => {
    expect(readSupplements('[{"label":"Appendix","url":"https://osf.io/abcde/"}]')).toEqual([
      { label: 'Appendix', url: 'https://osf.io/abcde/' },
    ])
  })
  it('drops unknown labels and anything malformed', () => {
    expect(
      readSupplements([
        { label: 'Tables', url: 'https://zenodo.org/1' },
        { label: 'Secret', url: 'https://x.org' },
        { url: 'https://y.org' },
        'https://z.org',
      ]),
    ).toEqual([{ label: 'Tables', url: 'https://zenodo.org/1' }])
  })
  it('is empty for nothing or bad JSON', () => {
    expect(readSupplements(null)).toEqual([])
    expect(readSupplements('not json')).toEqual([])
  })
})

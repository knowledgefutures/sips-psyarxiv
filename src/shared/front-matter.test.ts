import { describe, expect, it } from 'vitest'

import { parseFrontMatter } from './front-matter'

describe('parseFrontMatter', () => {
  it('reads key: value lines and the body', () => {
    const r = parseFrontMatter(
      '---\ntitle: Terms of use\nupdated: 2026-12-02\n---\n\nHello: there.\n',
    )
    expect(r.meta).toEqual({ title: 'Terms of use', updated: '2026-12-02' })
    expect(r.body).toBe('Hello: there.')
  })
  it('leaves a file without front matter as body', () => {
    expect(parseFrontMatter('Just text')).toEqual({ meta: {}, body: 'Just text' })
  })
})

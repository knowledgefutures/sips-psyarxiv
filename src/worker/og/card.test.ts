import { describe, expect, it } from 'vitest'

import type { PreprintRecord, PreprintVersion } from '../catalog/search'
import {
  byline,
  cardHash,
  covered,
  imagePath,
  monthYear,
  plain,
  preprintCard,
  SITE_IMAGE_PATH,
} from './card'

const v1 = { version: 1, title: '', postedAt: '2025-04-04 09:01:42', state: 'published' }
const v3 = { version: 3, title: '', postedAt: '2026-04-24 16:49:18', state: 'published' }
const rec = {
  id: 'bupz6',
  title: 'Sleep Links Gist Abstraction to Veridical Memory',
  state: 'published',
  firstPostedAt: '2025-04-04 09:01:42',
  purgedAt: null,
  authorCount: 4,
  authors: ['Juliane Nagel', 'Samuel Sander', 'Susanne Diekelmann', 'Gordon Feld'].map((name) => ({
    name,
  })),
  versions: [v1, v3],
} as unknown as PreprintRecord
const card = (over: Partial<PreprintRecord> = {}, v = v3) =>
  preprintCard({ ...rec, ...over }, { ...rec, ...over }, v as PreprintVersion)

describe('byline', () => {
  it('names up to four authors, then the first three and the rest as a count', () => {
    expect(byline(['A'])).toBe('A')
    expect(byline(['A', 'B'])).toBe('A and B')
    expect(byline(['A', 'B', 'C', 'D'])).toBe('A, B, C, and D')
    expect(byline(['A', 'B', 'C', 'D', 'E'])).toBe('A, B, C, and 2 others')
    // The record lists fewer names than it has authors.
    expect(byline(['A', 'B', 'C'], 212)).toBe('A, B, C, and 209 others')
    expect(byline([])).toBe('')
  })
})

describe('text', () => {
  it('spells out ligatures pasted from PDFs and collapses whitespace', () => {
    expect(plain('  Inefﬁcient   eye\nmovements ')).toBe('Inefficient eye movements')
  })
  it('knows what the bundled fonts draw', () => {
    expect(covered('Ψ and χ²: Łódź café — Влияние')).toBe(true)
    expect(covered('神経心理学誌')).toBe(false)
    expect(covered('Math ≠ Me')).toBe(false)
  })
  it('dates by month', () => {
    expect(monthYear('2025-04-04 09:01:42')).toBe('April 2025')
    expect(monthYear(null)).toBe('')
  })
})

describe('preprintCard', () => {
  it('describes a version: its title, byline and date', () => {
    expect(card()).toEqual({
      kind: 'preprint',
      title: 'Sleep Links Gist Abstraction to Veridical Memory',
      byline: 'Juliane Nagel, Samuel Sander, Susanne Diekelmann, and Gordon Feld',
      dated: 'Version 3, April 2026',
      withdrawn: false,
    })
    expect(card({}, v1)?.dated).toBe('Posted April 2025')
    expect(card({ state: 'withdrawn' })?.withdrawn).toBe(true)
  })

  it('leaves purged preprints and text the fonts lack to the site image', () => {
    expect(card({ purgedAt: '2026-01-01 00:00:00' })).toBeNull()
    expect(card({ title: '青年“佛系”行为形成的社会原因' })).toBeNull()
    expect(imagePath('bupz6', 3, null)).toBe(SITE_IMAGE_PATH)
  })

  it('addresses each card by what it shows', () => {
    const a = card()!
    expect(imagePath('bupz6', 3, a)).toBe(`/og/bupz6/v3.png?h=${cardHash(a)}`)
    expect(cardHash(a)).toBe(cardHash(card()!))
    expect(cardHash({ ...a, title: 'Another title' })).not.toBe(cardHash(a))
  })
})

// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { createTestD1 } from '../test/d1-sqlite'
import { markdownText, newsExcerpt, newsStatus, readingMinutes, slugify } from './news'
import { normalizeNewsMarkdown } from './news-markdown'

describe('slugify', () => {
  it('makes an address from a title', () => {
    expect(slugify('PsyArXiv is moving to a new platform!')).toBe(
      'psyarxiv-is-moving-to-a-new-platform',
    )
    expect(slugify('Preprints: Where They Fit in Today’s Policy')).toBe(
      'preprints-where-they-fit-in-today-s-policy',
    )
    expect(slugify('Café & Co.')).toBe('cafe-and-co')
    expect(slugify('  ')).toBe('')
  })
})

describe('markdownText', () => {
  it('keeps the words and drops the markup', () => {
    const md = [
      '## A heading',
      '',
      'Some **bold**, *italic*, and [a link](https://x.org) &amp; more.',
      '',
      '![a logo](/images/news/logo.png)',
      '',
      '- one',
      '- two',
      '',
      '| a | b |',
      '| --- | --- |',
      '| c | d |',
      '',
      '> quoted',
    ].join('\n')
    expect(markdownText(md)).toBe('A heading Some bold, italic, and a link & more. one two quoted')
  })

  it('cuts an excerpt at a word', () => {
    const md = 'word '.repeat(100)
    const ex = newsExcerpt(md, 50)
    expect(ex.endsWith('word…')).toBe(true)
    expect(ex.length).toBeLessThanOrEqual(51)
    expect(newsExcerpt('Short.')).toBe('Short.')
  })

  it('counts reading time from the words', () => {
    expect(readingMinutes('word '.repeat(460))).toBe(2)
    expect(readingMinutes('')).toBe(1)
  })
})

describe('newsStatus', () => {
  const at = Date.parse('2026-12-02T12:00:00Z')
  it('reads a post’s date', () => {
    expect(newsStatus(null, at)).toBe('Draft')
    expect(newsStatus('2026-12-01 09:00:00', at)).toBe('Published')
    expect(newsStatus('2026-12-03 09:00:00', at)).toBe('Scheduled')
  })
})

describe('the editor’s Markdown', () => {
  it('leaves every seeded post as it is, so opening one changes nothing', () => {
    const { sqlite } = createTestD1()
    const rows = sqlite.prepare('SELECT slug, body FROM news_posts').all() as {
      slug: string
      body: string
    }[]
    expect(rows.length).toBe(28)
    for (const r of rows) expect(normalizeNewsMarkdown(r.body), r.slug).toBe(r.body)
  })

  it('keeps what the toolbar can make', () => {
    const md = [
      '## Heading',
      '',
      'Text with **bold**, *italic*, ~~struck~~, and [a link](https://example.org).',
      '',
      '- one',
      '- two',
      '',
      '1. first',
      '2. second',
      '',
      '> A quote',
      '',
      '![A chart](/files/news/abc.png)',
      '',
      '---',
    ].join('\n')
    expect(normalizeNewsMarkdown(md)).toBe(md)
  })
})

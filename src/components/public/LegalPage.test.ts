import { describe, expect, it } from 'vitest'

import faq from '~/content/faq.md?raw'
import policies from '~/content/policies.md?raw'
import { parseFrontMatter } from '~/shared/front-matter'

import { renderMarkdown } from './LegalPage'

describe('renderMarkdown', () => {
  it('gives headings ids from their text, or the id written after them', () => {
    const { html, headings } = renderMarkdown(
      '## Decision appeals {#appeals}\n\n### What is a preprint?\n',
    )
    expect(html).toContain('<h2 id="appeals">Decision appeals</h2>')
    expect(html).toContain('<h3 id="what-is-a-preprint">What is a preprint?</h3>')
    expect(headings).toEqual([
      { depth: 2, id: 'appeals', text: 'Decision appeals' },
      { depth: 3, id: 'what-is-a-preprint', text: 'What is a preprint?' },
    ])
  })

  it('keeps ids unique', () => {
    const { headings } = renderMarkdown('## Notes\n\n## Notes\n')
    expect(headings.map((h) => h.id)).toEqual(['notes', 'notes-2'])
  })

  it.each([
    ['faq', faq],
    ['policies', policies],
  ])('%s: every in-page link has a heading to go to', (_, source) => {
    const { html, headings } = renderMarkdown(parseFrontMatter(source).body)
    const ids = new Set(headings.map((h) => h.id))
    for (const [, id] of html.matchAll(/href="#([^"]+)"/g)) expect(ids).toContain(id)
    expect(html).not.toContain('{#')
  })
})

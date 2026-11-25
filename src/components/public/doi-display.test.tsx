import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'

import { DoiValue } from '~/components/DoiValue'
import { sideBoxDoi, type SideBoxDoi } from '~/shared/dois'

import { LicenseValue } from './bits'
import { DoiCard } from './DoiCard'

/** The markup's text, without the line-break hint and the DOI's own span. */
const text = (html: string) => html.replace(/<wbr\/><span[^>]*>([^<]*)<\/span>/g, '$1')

const card = (doi: SideBoxDoi, publicationDoi: string | null = null) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <DoiCard p={{ id: 'abc12', version: 2 }} doi={doi} publicationDoi={publicationDoi} />
    </MemoryRouter>,
  )

describe('DoiValue', () => {
  it('writes a real DOI in full, as a link', () => {
    const html = renderToStaticMarkup(<DoiValue shown={{ kind: 'real', doi: '10.31234/abc12' }} />)
    expect(html).toContain('href="https://doi.org/10.31234/abc12"')
    expect(text(html)).toContain('>https://doi.org/10.31234/abc12</a>')
  })

  it('may break after doi.org/ only, never inside the DOI', () => {
    const html = renderToStaticMarkup(
      <DoiValue shown={{ kind: 'real', doi: '10.31234/osf.io/cn59h_v12' }} />,
    )
    expect(html).toMatch(
      /https:\/\/doi\.org\/<wbr\/><span class="inline-block max-w-full [^"]*\[overflow-wrap:anywhere\] \[text-decoration:inherit\]">10\.31234\/osf\.io\/cn59h_v12<\/span>/,
    )
    expect(html.match(/<wbr\/>/g)).toHaveLength(1)
  })

  it('writes a test DOI in full, as plain text with its label', () => {
    const html = text(
      renderToStaticMarkup(<DoiValue shown={{ kind: 'test', doi: '10.21428/abc12_v2' }} />),
    )
    expect(html).toContain('https://doi.org/10.21428/abc12_v2')
    expect(html).not.toContain('<a')
    expect(html).toContain('Test DOI, does not resolve')
  })
})

describe('DoiCard', () => {
  it("the latest version's page: the base, with a copy button", () => {
    const html = text(
      card(
        sideBoxDoi(
          true,
          { kind: 'test', doi: '10.21428/abc12' },
          { kind: 'test', doi: '10.21428/abc12_v2' },
        ),
      ),
    )
    expect(html).toContain('>DOI</dt>')
    expect(html).toContain('https://doi.org/10.21428/abc12<span')
    expect(html).not.toContain('abc12_v2')
    expect(html).toContain('aria-label="Copy DOI"')
    expect(html).toContain('aria-live="polite"')
  })

  it("no base: the latest version's own DOI, and the journal's", () => {
    const html = text(
      card(
        sideBoxDoi(true, null, { kind: 'real', doi: '10.31234/osf.io/abc12_v2' }),
        '10.1177/0956797625',
      ),
    )
    expect(html).toContain('>https://doi.org/10.31234/osf.io/abc12_v2</a>')
    expect(html).toContain('>Published in a journal</dt>')
    expect(html).toContain('>https://doi.org/10.1177/0956797625</a>')
    expect(html.match(/aria-label="Copy DOI"/g)).toHaveLength(2)
  })

  it('pending: being registered, nothing to copy', () => {
    const html = card(sideBoxDoi(true, { kind: 'pending' }, null))
    expect(html).toContain('Being registered')
    expect(html).not.toContain('Copy DOI')
  })

  it('nothing to show: no card', () => {
    expect(card(sideBoxDoi(true, null, null))).toBe('')
  })

  it('an older version: a link to the latest instead of a DOI; the journal stays', () => {
    const html = card(
      sideBoxDoi(
        false,
        { kind: 'real', doi: '10.31234/abc12' },
        { kind: 'real', doi: '10.31234/abc12_v1' },
      ),
      '10.1177/0956797625',
    )
    expect(html).not.toContain('abc12_v1')
    expect(html).toContain('href="/preprint/abc12/v2"')
    expect(html).toContain('Go to the latest version (version 2)')
    expect(html).toContain('DOI is under Versions')
    expect(html).toContain('Published in a journal')
  })
})

describe('LicenseValue', () => {
  it('a CC license: its marks, linking to the deed', () => {
    const html = renderToStaticMarkup(<LicenseValue name="CC BY 4.0" />)
    expect(html).toContain('href="https://creativecommons.org/licenses/by/4.0/"')
    expect(html).toContain('src="/cc/cc.svg"')
    expect(html).toContain('src="/cc/by.svg"')
    expect(html).toContain('alt=""')
  })

  it('no license: muted text, no link', () => {
    const html = renderToStaticMarkup(<LicenseValue name="No license" />)
    expect(html).toContain('No license')
    expect(html).not.toContain('<a')
  })
})

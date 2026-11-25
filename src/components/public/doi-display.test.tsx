import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'

import { DoiValue } from '~/components/DoiValue'
import { sideBoxDoi, type SideBoxDoi } from '~/shared/dois'

import { SideBoxDoiRow } from './PreprintExtras'

const row = (doi: SideBoxDoi) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <dl>
        <SideBoxDoiRow p={{ id: 'abc12', version: 2 }} doi={doi} />
      </dl>
    </MemoryRouter>,
  )

describe('DoiValue', () => {
  it('writes a real DOI in full, as a link', () => {
    const html = renderToStaticMarkup(<DoiValue shown={{ kind: 'real', doi: '10.31234/abc12' }} />)
    expect(html).toContain('href="https://doi.org/10.31234/abc12"')
    expect(html).toContain('>https://doi.org/10.31234/abc12</a>')
  })

  it('writes a test DOI in full, as plain text with its label', () => {
    const html = renderToStaticMarkup(
      <DoiValue shown={{ kind: 'test', doi: '10.21428/abc12_v2' }} />,
    )
    expect(html).toContain('https://doi.org/10.21428/abc12_v2')
    expect(html).not.toContain('<a')
    expect(html).toContain('Test DOI, does not resolve')
  })
})

describe('SideBoxDoiRow', () => {
  it("the latest version's page: the base, labelled DOI", () => {
    const html = row(
      sideBoxDoi(
        true,
        { kind: 'test', doi: '10.21428/abc12' },
        { kind: 'test', doi: '10.21428/abc12_v2' },
      ),
    )
    expect(html).toContain('>DOI</dt>')
    expect(html).toContain('>https://doi.org/10.21428/abc12</span>')
    expect(html).not.toContain('abc12_v2')
  })

  it("no base: the latest version's own DOI", () => {
    const html = row(sideBoxDoi(true, null, { kind: 'real', doi: '10.31234/osf.io/abc12_v2' }))
    expect(html).toContain('>DOI</dt>')
    expect(html).toContain('>https://doi.org/10.31234/osf.io/abc12_v2</a>')
  })

  it('pending: being registered', () => {
    expect(row(sideBoxDoi(true, { kind: 'pending' }, null))).toContain('Being registered')
  })

  it('an older version: a link to the latest instead of a DOI', () => {
    const html = row(
      sideBoxDoi(
        false,
        { kind: 'real', doi: '10.31234/abc12' },
        { kind: 'real', doi: '10.31234/abc12_v1' },
      ),
    )
    expect(html).not.toContain('doi.org')
    expect(html).toContain('href="/preprint/abc12/v2"')
    expect(html).toContain('Go to latest (version 2)')
    expect(html).toContain('listed under Versions')
  })
})

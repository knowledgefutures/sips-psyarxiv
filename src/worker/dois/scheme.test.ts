import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { baseDoi, DEFAULT_DOI_SETTINGS, doiSettings, doiTarget, seriesDoi } from './scheme'

describe('doiSettings', () => {
  it('reads DOI_PREFIX and DOI_SCHEME', () => {
    expect(doiSettings({ DOI_PREFIX: '10.31234', DOI_SCHEME: 'series' })).toEqual({
      prefix: '10.31234',
      scheme: 'series',
    })
    expect(doiSettings({ DOI_PREFIX: ' 10.31234 ', DOI_SCHEME: 'sibling\n' })).toEqual({
      prefix: '10.31234',
      scheme: 'sibling',
    })
  })

  it('falls back to the defaults when a setting is absent or empty: a base and _v<n>', () => {
    expect(doiSettings({})).toEqual({ prefix: '10.21428', scheme: 'series' })
    expect(doiSettings({ DOI_PREFIX: '', DOI_SCHEME: ' ' })).toEqual(DEFAULT_DOI_SETTINGS)
  })

  it.each(['10.31234/', 'doi:10.31234', '10.123', '11.21428', '10.1234567890', '10.31234/osf.io'])(
    'refuses %s as a prefix',
    (prefix) => {
      expect(() => doiSettings({ DOI_PREFIX: prefix })).toThrow(/DOI_PREFIX must be a DOI prefix/)
    },
  )

  it.each(['serie', 'Series', 'minted', 'child'])('refuses %s as a scheme', (scheme) => {
    expect(() => doiSettings({ DOI_SCHEME: scheme })).toThrow(
      'DOI_SCHEME must be series or sibling',
    )
  })

  it('the defaults are what wrangler.jsonc sets', () => {
    const config = readFileSync(join(import.meta.dirname, '../../../wrangler.jsonc'), 'utf8')
    const value = (name: string) => config.match(new RegExp(`"${name}":\\s*"([^"]*)"`))?.[1]
    expect({ prefix: value('DOI_PREFIX'), scheme: value('DOI_SCHEME') }).toEqual(
      DEFAULT_DOI_SETTINGS,
    )
  })
})

describe('doiTarget', () => {
  const v1 = { preprintId: 'k7f2m', version: 1, fromOsf: false }

  it('sibling: Doily mints under the prefix', () => {
    expect(doiTarget({ prefix: '10.31234', scheme: 'sibling' }, v1)).toEqual({ prefix: '10.31234' })
  })

  it('series: the DOI is named from the id and version number', () => {
    const series = { prefix: '10.31234', scheme: 'series' } as const
    expect(doiTarget(series, v1)).toEqual({ doi: '10.31234/k7f2m_v1' })
    expect(doiTarget(series, { ...v1, preprintId: 'abcde', version: 3, fromOsf: true })).toEqual({
      doi: '10.31234/osf.io/abcde_v3',
    })
  })
})

describe('baseDoi and seriesDoi', () => {
  it("a preprint begun here is <prefix>/<id>; one from OSF keeps OSF's plain DOI", () => {
    expect(baseDoi('10.31234', { preprintId: 'k7f2m', fromOsf: false })).toBe('10.31234/k7f2m')
    expect(baseDoi('10.31234', { preprintId: 'abcde', fromOsf: true })).toBe(
      '10.31234/osf.io/abcde',
    )
  })

  it('a version is its base and _v<n>; only OSF preprints carry osf.io/', () => {
    expect(seriesDoi('10.31234', { preprintId: 'abcde', version: 2, fromOsf: true })).toBe(
      '10.31234/osf.io/abcde_v2',
    )
    expect(seriesDoi('10.21428', { preprintId: 'k7f2m', version: 12, fromOsf: false })).toBe(
      '10.21428/k7f2m_v12',
    )
  })
})

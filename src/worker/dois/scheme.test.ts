import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { baseDoi, DEFAULT_DOI_SETTINGS, doiSettings, versionDoi } from './scheme'

describe('doiSettings', () => {
  it('reads DOI_PREFIX', () => {
    expect(doiSettings({ DOI_PREFIX: '10.31234' })).toEqual({ prefix: '10.31234' })
    expect(doiSettings({ DOI_PREFIX: ' 10.31234 \n' })).toEqual({ prefix: '10.31234' })
  })

  it('falls back to the default when it is absent or empty', () => {
    expect(doiSettings({})).toEqual({ prefix: '10.21428' })
    expect(doiSettings({ DOI_PREFIX: ' ' })).toEqual(DEFAULT_DOI_SETTINGS)
  })

  it.each(['10.31234/', 'doi:10.31234', '10.123', '11.21428', '10.1234567890', '10.31234/osf.io'])(
    'refuses %s as a prefix',
    (prefix) => {
      expect(() => doiSettings({ DOI_PREFIX: prefix })).toThrow(/DOI_PREFIX must be a DOI prefix/)
    },
  )

  it('the default is what wrangler.jsonc sets, and there is no DOI_SCHEME', () => {
    const config = readFileSync(join(import.meta.dirname, '../../../wrangler.jsonc'), 'utf8')
    expect(config.match(/"DOI_PREFIX":\s*"([^"]*)"/)?.[1]).toBe(DEFAULT_DOI_SETTINGS.prefix)
    expect(config).not.toMatch(/"DOI_SCHEME"/)
  })
})

describe('baseDoi and versionDoi', () => {
  it("a preprint begun here is <prefix>/<id>; one from OSF keeps OSF's plain DOI", () => {
    expect(baseDoi('10.31234', { preprintId: 'k7f2m', fromOsf: false })).toBe('10.31234/k7f2m')
    expect(baseDoi('10.31234', { preprintId: 'abcde', fromOsf: true })).toBe(
      '10.31234/osf.io/abcde',
    )
  })

  it('a version is its base and _v<n>; only OSF preprints carry osf.io/', () => {
    expect(versionDoi('10.31234', { preprintId: 'abcde', version: 2, fromOsf: true })).toBe(
      '10.31234/osf.io/abcde_v2',
    )
    expect(versionDoi('10.21428', { preprintId: 'k7f2m', version: 12, fromOsf: false })).toBe(
      '10.21428/k7f2m_v12',
    )
  })
})

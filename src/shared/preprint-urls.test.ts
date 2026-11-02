import { describe, expect, it } from 'vitest'

import { legacyRootId, parseVersionSegment, preprintPath, splitVersionedId } from './preprint-urls'

describe('preprint URLs', () => {
  it('builds the work and version paths', () => {
    expect(preprintPath('7hcjw')).toBe('/preprint/7hcjw')
    expect(preprintPath('7hcjw', 2)).toBe('/preprint/7hcjw/v2')
    expect(preprintPath('7hcjw', 2, 1)).toBe('/preprint/7hcjw/v2.1')
  })

  it("splits OSF's <id>_v<n>", () => {
    expect(splitVersionedId('7hcjw_v2')).toEqual({ id: '7hcjw', version: 2 })
    expect(splitVersionedId('7hcjw')).toBeNull()
    expect(splitVersionedId('7hcjw_v0')).toBeNull()
  })

  it('reads a version segment', () => {
    expect(parseVersionSegment('v3')).toEqual({ version: 3, sub: null })
    expect(parseVersionSegment('3')).toEqual({ version: 3, sub: null })
    expect(parseVersionSegment('v2.1')).toEqual({ version: 2, sub: 1 })
    expect(parseVersionSegment('v0')).toBeNull()
    expect(parseVersionSegment('v2.0')).toBeNull()
    expect(parseVersionSegment('latest')).toBeNull()
  })

  it('recognises short links at the root', () => {
    expect(legacyRootId('/7hcjw')).toBe('7hcjw')
    expect(legacyRootId('/7HCJW_v1/')).toBe('7hcjw_v1')
    expect(legacyRootId('/search')).toBeNull()
    expect(legacyRootId('/preprint/7hcjw')).toBeNull()
  })
})

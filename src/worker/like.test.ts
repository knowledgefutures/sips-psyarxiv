import { describe, expect, it } from 'vitest'

import { containsPattern, fitBytes, LIKE_MAX_BYTES, versionPrefixPattern } from './like'

const bytes = (s: string) => new TextEncoder().encode(s).length

describe('containsPattern', () => {
  it('leaves a short term as it is', () => {
    expect(containsPattern('memory')).toBe('%memory%')
  })

  it('cuts a whole pasted title to fit D1', () => {
    const title =
      'Conversation and Physical Activity for Children with Autism: A Mixed-Methods Study'
    const p = containsPattern(title)
    expect(bytes(p)).toBeLessThanOrEqual(LIKE_MAX_BYTES)
    expect(title.startsWith(p.slice(1, -1))).toBe(true)
  })

  it('never splits a character', () => {
    const p = containsPattern('Justus-Liebig-Universität Gießen über Ökologie und Ärger')
    expect(bytes(p)).toBeLessThanOrEqual(LIKE_MAX_BYTES)
    expect(p).not.toContain('�')
  })
})

describe('fitBytes', () => {
  it('drops trailing space left by the cut', () => {
    expect(fitBytes('abc def', 4)).toBe('abc')
  })
})

describe('versionPrefixPattern', () => {
  it('stays within D1', () => {
    expect(versionPrefixPattern('nbdwj')).toBe('nbdwj_v%')
    expect(bytes(versionPrefixPattern('x'.repeat(80)))).toBeLessThanOrEqual(LIKE_MAX_BYTES)
  })
})

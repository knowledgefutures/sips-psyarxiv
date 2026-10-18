import { describe, expect, it } from 'vitest'

import { matchingPreset, PRESETS, TOKENS } from './tokens'

describe('presets', () => {
  it('only set real tokens, with values the controls can show', () => {
    for (const p of PRESETS) {
      for (const [key, value] of Object.entries(p.values)) {
        const t = TOKENS.find((x) => x.key === key)
        expect(t, `${p.id}: unknown token ${key}`).toBeDefined()
        if (!t) continue
        if (t.kind === 'color') expect(value, `${p.id} ${key}`).toMatch(/^#[0-9a-f]{6}$/i)
        if (t.kind === 'range') {
          expect(typeof value).toBe('number')
          expect(value as number, `${p.id} ${key}`).toBeGreaterThanOrEqual(t.min)
          expect(value as number, `${p.id} ${key}`).toBeLessThanOrEqual(t.max)
        }
        if (t.kind === 'choice') {
          expect(
            t.options.map((o) => o.value),
            `${p.id} ${key}`,
          ).toContain(value)
        }
      }
    }
  })

  it('recognise a look exactly, and the defaults as Classic', () => {
    expect(matchingPreset({})?.id).toBe('classic')
    const minimal = PRESETS.find((p) => p.id === 'minimal')!
    expect(matchingPreset({ ...minimal.values })?.id).toBe('minimal')
    expect(matchingPreset({ ...minimal.values, '--space': 0.3 })).toBeNull()
  })
})

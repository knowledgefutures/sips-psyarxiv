// @vitest-environment node
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { TEST_OG_FONTS as fonts } from '~/test/og-fonts'

import {
  byline,
  linesAt,
  OG_HEIGHT,
  OG_WIDTH,
  preprintTree,
  TITLE_SIZES,
  type Catalog,
  type PreprintCard,
} from './card'
import { cardSvg, renderCard, titleLines, titleSize } from './render'

const catalog: Catalog = {
  windows: [188, 983, 2324, 3410, 5873, 6397, 6093, 6547, 6299, 7646, 8707],
  since: 2016,
  total: 54467,
}
const card = (title: string, over: Partial<PreprintCard> = {}): PreprintCard => ({
  kind: 'preprint',
  title,
  byline: byline(['Juliane Nagel', 'Samuel Sander', 'Susanne Diekelmann', 'Gordon Feld']),
  dated: 'Version 3, April 2026',
  withdrawn: false,
  ...over,
})
const SHORT = 'Sleep Links Gist Abstraction to Veridical Memory'
const LONG =
  'Questionable prospective effects between perceived discrimination and problematic mobile video gaming: A reassessment of Cheng et al. (2026) using random intercept cross-lagged panel models with measurement invariance across waves and genders in a large adolescent sample'

/** A PNG's width and height, from its header. */
function size(png: Uint8Array): [number, number] {
  const v = new DataView(png.buffer, png.byteOffset)
  return [v.getUint32(16), v.getUint32(20)]
}

describe('share image rendering', () => {
  it('draws a 1200×630 PNG', async () => {
    const png = await renderCard(card(SHORT), fonts, catalog)
    expect([...png.slice(1, 4)].map((c) => String.fromCharCode(c)).join('')).toBe('PNG')
    expect(size(png)).toEqual([OG_WIDTH, OG_HEIGHT])
  })

  it('sets short titles large and long ones smaller, always inside the box', async () => {
    expect(await titleSize(SHORT, fonts)).toBe(TITLE_SIZES[0])
    const s = await titleSize(LONG, fonts)
    expect(s).toBeLessThan(TITLE_SIZES[0])
    expect(await titleLines(LONG, s, fonts)).toBeLessThanOrEqual(linesAt(s))
    // Too long for any size: the smallest, cut with an ellipsis by the layout.
    expect(await titleSize(LONG.repeat(3), fonts)).toBe(TITLE_SIZES.at(-1))
  })

  it('draws markup in a title or name as text, never as markup', async () => {
    const evil =
      '</text><text y="5000">x</text><script>alert(1)</script><image href="https://evil.example/x"/>'
    const svg = await cardSvg(
      preprintTree(card(evil, { byline: byline([evil]) }), TITLE_SIZES.at(-1)!, catalog),
      fonts,
    )
    expect(svg).not.toMatch(/<text|<script|evil\.example/)
    expect(svg.match(/<image/g)).toHaveLength(1) // the logo
    // The measuring layout keeps text, escaped: still one run per line, no extra lines.
    expect(await titleLines(evil, 60, fonts)).toBeLessThanOrEqual(3)
  })

  it('draws the site card', async () => {
    expect(size(await renderCard({ kind: 'site' }, fonts, catalog))).toEqual([OG_WIDTH, OG_HEIGHT])
  })

  // OG_PREVIEW_DIR=/tmp/og pnpm vitest run src/worker/og/render.test.ts writes samples to look at.
  it.skipIf(!process.env.OG_PREVIEW_DIR)('writes samples', async () => {
    const dir = process.env.OG_PREVIEW_DIR!
    mkdirSync(dir, { recursive: true })
    const samples: [string, PreprintCard][] = [
      ['short', card(SHORT)],
      ['long', card(LONG, { byline: byline(['Kimmo Sorjonen', 'Bo Melin', 'Marika Melin'], 212) })],
      [
        'scripts',
        card('Ψ and χ²: Łódź café studies of α-synuclein — Влияние', { withdrawn: true }),
      ],
    ]
    for (const [name, c] of samples)
      writeFileSync(join(dir, `${name}.png`), await renderCard(c, fonts, catalog))
    writeFileSync(join(dir, 'site.png'), await renderCard({ kind: 'site' }, fonts, catalog))
  })
})

/**
 * The share images' fonts, bundled into the Worker as data (wrangler.jsonc `rules`: `*.woff`):
 * Source Serif 4 Semibold for titles and Source Sans 3 Regular for the rest, in the four subsets
 * card.ts names (latin, latin-ext, greek, cyrillic), about 170 KB. WOFF, not WOFF2: satori reads
 * only TrueType, OpenType and WOFF.
 */
import type { Font } from '@cf-wasm/satori'
import sansCyrillic from '@fontsource/source-sans-3/files/source-sans-3-cyrillic-400-normal.woff'
import sansGreek from '@fontsource/source-sans-3/files/source-sans-3-greek-400-normal.woff'
import sansLatin from '@fontsource/source-sans-3/files/source-sans-3-latin-400-normal.woff'
import sansLatinExt from '@fontsource/source-sans-3/files/source-sans-3-latin-ext-400-normal.woff'
import serifCyrillic from '@fontsource/source-serif-4/files/source-serif-4-cyrillic-600-normal.woff'
import serifGreek from '@fontsource/source-serif-4/files/source-serif-4-greek-600-normal.woff'
import serifLatin from '@fontsource/source-serif-4/files/source-serif-4-latin-600-normal.woff'
import serifLatinExt from '@fontsource/source-serif-4/files/source-serif-4-latin-ext-600-normal.woff'

import { SANS, SERIF } from './card'

// The bundle hands these over as ArrayBuffers; vite/client (in tsconfig's types, for the SPA)
// declares `*.woff` imports as URL strings, so the type is corrected here.
const data = (f: unknown) => f as ArrayBuffer
const serif = [serifLatin, serifLatinExt, serifGreek, serifCyrillic].map(data)
const sans = [sansLatin, sansLatinExt, sansGreek, sansCyrillic].map(data)

export const OG_FONTS: Font[] = [
  ...serif.map((data, i) => ({
    name: SERIF[i]!,
    data,
    weight: 600 as const,
    style: 'normal' as const,
  })),
  ...sans.map((data, i) => ({
    name: SANS[i]!,
    data,
    weight: 400 as const,
    style: 'normal' as const,
  })),
]

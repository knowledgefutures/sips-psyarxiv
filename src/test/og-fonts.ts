/**
 * The share images' fonts read from node_modules, for tests: the Worker's own (og/fonts.ts) come
 * through wrangler's bundling, which vitest doesn't do.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import type { Font } from '@cf-wasm/satori'

import { SANS, SERIF, SUBSETS } from '~/worker/og/card'

const dir = join(import.meta.dirname, '../../node_modules/@fontsource')

export const TEST_OG_FONTS: Font[] = SUBSETS.flatMap((s, i) => [
  {
    name: SERIF[i]!,
    data: readFileSync(`${dir}/source-serif-4/files/source-serif-4-${s}-600-normal.woff`),
    weight: 600 as const,
    style: 'normal' as const,
  },
  {
    name: SANS[i]!,
    data: readFileSync(`${dir}/source-sans-3/files/source-sans-3-${s}-400-normal.woff`),
    weight: 400 as const,
    style: 'normal' as const,
  },
])

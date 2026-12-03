/**
 * Draws a card (card.ts) as a 1200×630 PNG: satori lays it out as SVG, resvg paints it. Both are
 * the Workers builds (`@cf-wasm/*`, WebAssembly imported as modules, which Workers require);
 * vitest gets their Node builds. Loaded only when an image is asked for (routes/og.ts imports this
 * lazily), so other requests never instantiate the WebAssembly.
 *
 * The title takes the largest size in TITLE_SIZES whose lines fit its box, found by laying the
 * title out alone at each size and counting the lines; past the smallest it is cut with an
 * ellipsis.
 */
import { Resvg } from '@cf-wasm/resvg'
import { satori, type Font } from '@cf-wasm/satori'

import {
  linesAt,
  OG_HEIGHT,
  OG_WIDTH,
  preprintTree,
  siteTree,
  titleEl,
  TITLE_SIZES,
  type Card,
  type El,
  type YearCount,
} from './card'

/** How many lines `title` takes at `size`: satori's text, unembedded, is one `<text>` per run. */
export async function titleLines(title: string, size: number, fonts: Font[]): Promise<number> {
  const svg = await satori(titleEl(title, size) as never, {
    width: OG_WIDTH,
    height: OG_HEIGHT * 4,
    fonts,
    embedFont: false,
  })
  const ys = new Set<string>()
  for (const m of svg.matchAll(/<text[^>]*\sy="([\d.]+)"/g))
    ys.add(Math.round(Number(m[1])).toString())
  return Math.max(1, ys.size)
}

export async function titleSize(title: string, fonts: Font[]): Promise<number> {
  for (const size of TITLE_SIZES) {
    if ((await titleLines(title, size, fonts)) <= linesAt(size)) return size
  }
  return TITLE_SIZES.at(-1)!
}

export async function treeFor(card: Card, fonts: Font[], years: YearCount[]): Promise<El> {
  if (card.kind === 'site') return siteTree(years)
  return preprintTree(card, await titleSize(card.title, fonts), years)
}

/**
 * The card as SVG. Text is drawn as glyph outlines (satori embeds the fonts), so nothing a title
 * says can become markup: the only element that is not a shape is the logo's image, ours.
 */
export function cardSvg(tree: El, fonts: Font[]): Promise<string> {
  return satori(tree as never, { width: OG_WIDTH, height: OG_HEIGHT, fonts })
}

export async function renderPng(tree: El, fonts: Font[]): Promise<Uint8Array> {
  const resvg = await Resvg.async(await cardSvg(tree, fonts), { fitTo: { mode: 'original' } })
  return resvg.render().asPng()
}

export async function renderCard(
  card: Card,
  fonts: Font[],
  years: YearCount[],
): Promise<Uint8Array> {
  return renderPng(await treeFor(card, fonts, years), fonts)
}

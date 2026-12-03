/**
 * Share images (Open Graph `og:image`): what one says and how it is laid out. A preprint's card is
 * its title in Source Serif, its authors and date in Source Sans, the logo, and a column of the
 * logo's squares for each year of the catalog (frozen: `SHAPE`), the last in the logo's red, on
 * the site's navy. Other pages share one site card. Rendering is render.ts; serving and caching
 * routes/og.ts.
 *
 * Everything here is plain data (satori's element objects), so the layout is tested without the
 * renderer.
 */
import { logoSvg, LOGO_ASPECT } from '~/shared/logo'

import type { PreprintRecord, PreprintVersion } from '../catalog/search'

export const OG_WIDTH = 1200
export const OG_HEIGHT = 630
/** Bump when the design changes: it is part of every card's address, so caches let go. */
export const OG_DESIGN = 3

const NAVY = '#0e152d'
const INK = '#ffffff'
const SOFT = '#c9d0e6'
const MUTED = '#8f99bd'
const RED = '#ef4459'
const PAD_X = 72
const PAD_Y = 64
const LOGO_H = 60

/**
 * One family name per font subset: satori looks for a glyph only in fonts named in the element's
 * `fontFamily`, and stops at the first font of a name, so subsets that shared a name would leave
 * Greek and Cyrillic letters as boxes.
 */
export const SUBSETS = ['latin', 'latin-ext', 'greek', 'cyrillic'] as const
export const SERIF = SUBSETS.map((s) => `Serif ${s}`)
export const SANS = SUBSETS.map((s) => `Sans ${s}`)

/** The code points the bundled subsets cover: fontsource's `unicode-range` for each. */
const RANGES: [number, number][] = [
  // latin
  [0x0000, 0x00ff],
  [0x0131, 0x0131],
  [0x0152, 0x0153],
  [0x02bb, 0x02bc],
  [0x02c6, 0x02c6],
  [0x02da, 0x02da],
  [0x02dc, 0x02dc],
  [0x0304, 0x0304],
  [0x0308, 0x0308],
  [0x0329, 0x0329],
  [0x2000, 0x206f],
  [0x20ac, 0x20ac],
  [0x2122, 0x2122],
  [0x2191, 0x2191],
  [0x2193, 0x2193],
  [0x2212, 0x2212],
  [0x2215, 0x2215],
  [0xfeff, 0xfeff],
  [0xfffd, 0xfffd],
  // latin-ext
  [0x0100, 0x02ba],
  [0x02bd, 0x02c5],
  [0x02c7, 0x02cc],
  [0x02ce, 0x02d7],
  [0x02dd, 0x02ff],
  [0x1d00, 0x1dbf],
  [0x1e00, 0x1e9f],
  [0x1ef2, 0x1eff],
  [0x2020, 0x2020],
  [0x20a0, 0x20ab],
  [0x20ad, 0x20c4],
  [0x2113, 0x2113],
  [0x2c60, 0x2c7f],
  [0xa720, 0xa7ff],
  // greek
  [0x0370, 0x0377],
  [0x037a, 0x037f],
  [0x0384, 0x038a],
  [0x038c, 0x038c],
  [0x038e, 0x03a1],
  [0x03a3, 0x03ff],
  // cyrillic
  [0x0301, 0x0301],
  [0x0400, 0x045f],
  [0x0490, 0x0491],
  [0x04b0, 0x04b1],
  [0x2116, 0x2116],
]

/** Whether the bundled fonts draw every character of `text` (else the card would show boxes). */
export function covered(text: string): boolean {
  for (const ch of text) {
    const c = ch.codePointAt(0)!
    if (!RANGES.some(([a, b]) => c >= a && c <= b)) return false
  }
  return true
}

const LIGATURES: Record<string, string> = {
  ﬀ: 'ff',
  ﬁ: 'fi',
  ﬂ: 'fl',
  ﬃ: 'ffi',
  ﬄ: 'ffl',
}

/** One line of text: whitespace collapsed, ligature characters (pasted from PDFs) spelled out. */
export function plain(s: string): string {
  return s
    .replace(/[ﬀ-ﬄ]/g, (c) => LIGATURES[c] ?? c)
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * `s` cut to `max` characters at a word, with an ellipsis. The card's limits are above what can
 * show (a title of 400 characters fills the box at the smallest size; the layout clamps the rest);
 * they keep text imported unchecked from OSF from making the layout work hard for nothing.
 */
export function clip(s: string, max: number): string {
  if (s.length <= max) return s
  const cut = s.slice(0, max)
  // At the last space if one is near the end, else mid-word at the limit.
  const space = cut.lastIndexOf(' ')
  return `${cut.slice(0, space > max - 20 ? space : max).trimEnd()}…`
}

/**
 * The byline: every name up to four ("A, B, C, and D"), else the first three and how many more.
 * `total` is the author count when the list given is shorter.
 */
export function byline(names: string[], total = names.length): string {
  const list = names.map((n) => clip(plain(n), 100)).filter(Boolean)
  const n = Math.max(total, list.length)
  if (!list.length) return ''
  if (n <= 4 && list.length === n) {
    if (n === 1) return list[0]!
    if (n === 2) return `${list[0]} and ${list[1]}`
    return `${list.slice(0, -1).join(', ')}, and ${list.at(-1)}`
  }
  const shown = list.slice(0, 3)
  return `${shown.join(', ')}, and ${n - shown.length} others`
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]
/** `2025-04-04 09:01:42` → `April 2025`. */
export function monthYear(at: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})/.exec(at ?? '')
  return m ? `${MONTHS[Number(m[2]) - 1]} ${m[1]}` : ''
}

export interface PreprintCard {
  kind: 'preprint'
  title: string
  byline: string
  /**
   * "Posted April 2025": when the preprint was first posted, on every version's card, so versions
   * that keep their title and authors share one image (`cardHash`).
   */
  dated: string
  withdrawn: boolean
}

export interface SiteCard {
  kind: 'site'
  /** Preprints posted: it only grows, so the site card shows it live. 0 leaves it out. */
  total: number
}

export type Card = PreprintCard | SiteCard

/** Whether a card can be drawn with the bundled fonts; if not, the site card stands in. */
export function drawable(card: PreprintCard): boolean {
  return covered(card.title) && covered(card.byline)
}

/**
 * The card for one version of a preprint (`shown` is the record as of that version, from
 * `recordAtVersion`), or null where only the site card will do: a purged preprint, or text the
 * fonts can't draw (about 0.4% of titles, almost all Chinese, Japanese or Korean).
 */
export function preprintCard(
  rec: PreprintRecord,
  shown: PreprintRecord,
  version: PreprintVersion,
): PreprintCard | null {
  if (rec.purgedAt) return null
  const card: PreprintCard = {
    kind: 'preprint',
    title: clip(plain(version.title || rec.title), 400),
    byline: byline(
      shown.authors.map((a) => a.name),
      shown.authorCount,
    ),
    dated: `Posted ${monthYear(rec.firstPostedAt ?? version.postedAt)}`,
    withdrawn: rec.state === 'withdrawn' || version.state === 'withdrawn',
  }
  return card.title && drawable(card) ? card : null
}

/**
 * A short hash of what a card shows and the design, which is the image's address: the same card
 * (another version with the same title and authors) is the same image, and a changed title or
 * byline, or a new design, is a new address that link previews fetch afresh (FNV-1a, 64 bits; not
 * a security measure).
 */
export function cardHash(card: Card): string {
  const s = JSON.stringify([OG_DESIGN, card])
  let h = 0xcbf29ce484222325n
  for (let i = 0; i < s.length; i++) {
    h ^= BigInt(s.charCodeAt(i))
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn
  }
  return h.toString(36)
}

/**
 * Where a drawn card is kept in storage (routes/og.ts), and the prefix of all of one preprint's,
 * which a purge deletes (moderation/removal.ts).
 */
export const imageKeyPrefix = (id: string) => `og/${id}-`
export const imageKey = (id: string, hash: string) => `${imageKeyPrefix(id)}${hash}.png`

/** The site card's address: the same for every page that isn't a preprint. */
export const SITE_IMAGE_PATH = `/og/site.png?d=${OG_DESIGN}`

/** A card's address, or the site card's when a version can't have its own. */
export function imagePath(id: string, card: PreprintCard | null): string {
  return card ? `/og/${id}/${cardHash(card)}.png` : SITE_IMAGE_PATH
}

/**
 * The squares' shape: preprints posted each year, 2016 to 2026, as of 2026-12-03, and frozen
 * there. The picture is part of the mark, not a live chart: drawn from live counts it would show
 * any slow month on every card it drew, and keep it there.
 */
export const SHAPE = [188, 983, 2324, 3410, 5873, 6397, 6093, 6547, 6299, 7646, 8707] as const

// --- Layout -----------------------------------------------------------------------------

type Style = Record<string, string | number>
export interface El {
  type: string
  props: { style?: Style; src?: string; width?: number; height?: number; children?: unknown }
}
const el = (type: string, style: Style, children?: unknown): El => ({
  type,
  props: { style, children },
})

/** Title sizes tried, largest first; the renderer takes the first that fits `TITLE_BOX`. */
export const TITLE_SIZES = [72, 64, 58, 52, 46, 41, 37] as const
export const TITLE_LEADING = 1.12
/** The title's box: the full width, from under the logo to above the byline. */
export const TITLE_BOX = { width: OG_WIDTH - 2 * PAD_X, height: 268 }
/** The most lines a size may take inside the box. */
export const linesAt = (size: number) =>
  Math.floor(TITLE_BOX.height / Math.ceil(size * TITLE_LEADING))

/**
 * The squares (`SHAPE`): a column a year, `wide` to a row, sized so the tallest is `rows` tall.
 */
function squares(o: { rows: number; wide: number; cell: number }): El {
  const windows: readonly number[] = SHAPE
  const gap = Math.round(o.cell * 0.3)
  const pitch = o.cell + gap
  const colGap = Math.round(o.cell * 0.9)
  const colW = o.wide * pitch - gap
  const busiest = Math.max(1, ...windows)
  const per = Math.max(1, Math.ceil(busiest / (o.rows * o.wide)))
  const cols = windows.map((n) => Math.max(1, Math.round(n / per)))
  const rows = Math.max(1, ...cols.map((k) => Math.ceil(k / o.wide)))
  const width = windows.length * (colW + colGap) - colGap
  const height = rows * pitch - gap
  const cells: El[] = []
  cols.forEach((k, i) => {
    const last = i === cols.length - 1
    const opacity = last ? 1 : 0.24 + (0.5 * i) / Math.max(1, cols.length - 1)
    for (let j = 0; j < k; j++) {
      cells.push(
        el('div', {
          position: 'absolute',
          left: i * (colW + colGap) + (j % o.wide) * pitch,
          top: height - (Math.floor(j / o.wide) + 1) * pitch + gap,
          width: o.cell,
          height: o.cell,
          backgroundColor: last ? RED : INK,
          opacity: Number(opacity.toFixed(2)),
        }),
      )
    }
  })
  return el('div', { display: 'flex', position: 'relative', width, height }, cells)
}

function logo(): El {
  const svg = logoSvg({ wordmark: INK })
  return {
    type: 'img',
    props: {
      src: `data:image/svg+xml;base64,${btoa(svg)}`,
      width: Math.round(LOGO_H * LOGO_ASPECT),
      height: LOGO_H,
    },
  }
}

const frame = (children: El[]): El =>
  el(
    'div',
    {
      display: 'flex',
      flexDirection: 'column',
      width: OG_WIDTH,
      height: OG_HEIGHT,
      padding: `${PAD_Y}px ${PAD_X}px`,
      backgroundColor: NAVY,
      color: INK,
      fontFamily: SANS.join(', '),
    },
    children,
  )

/** The title alone in its box, at one size: what the renderer measures. */
export function titleEl(title: string, size: number, clamp?: number): El {
  return el(
    'div',
    {
      display: 'block',
      width: TITLE_BOX.width,
      fontFamily: SERIF.join(', '),
      fontWeight: 600,
      fontSize: size,
      lineHeight: TITLE_LEADING,
      letterSpacing: Number((-0.01 * size).toFixed(2)),
      color: INK,
      ...(clamp ? { lineClamp: clamp } : {}),
    },
    title,
  )
}

export function preprintTree(card: PreprintCard, titleSize: number): El {
  const art = squares({ rows: 11, wide: 2, cell: 10 })
  return frame([
    logo(),
    el('div', { display: 'flex', marginTop: 40, height: TITLE_BOX.height }, [
      titleEl(card.title, titleSize, linesAt(titleSize)),
    ]),
    el(
      'div',
      { display: 'flex', flexGrow: 1, alignItems: 'flex-end', justifyContent: 'space-between' },
      [
        el('div', { display: 'flex', flexDirection: 'column', width: 700 }, [
          el(
            'div',
            { display: 'block', fontSize: 28, lineHeight: 1.3, color: SOFT, lineClamp: 2 },
            card.byline,
          ),
          el('div', { display: 'flex', fontSize: 22, color: MUTED, marginTop: 10 }, [
            ...(card.withdrawn
              ? [el('div', { display: 'flex', color: '#ff8a95', marginRight: 12 }, 'Withdrawn')]
              : []),
            el('div', { display: 'flex' }, card.dated),
          ]),
        ]),
        art,
      ],
    ),
  ])
}

export function siteTree(card: SiteCard): El {
  const { total } = card
  return frame([
    logo(),
    el(
      'div',
      {
        display: 'block',
        marginTop: 44,
        width: 860,
        fontFamily: SERIF.join(', '),
        fontWeight: 600,
        fontSize: 64,
        lineHeight: TITLE_LEADING,
        letterSpacing: -0.64,
      },
      'A free, moderated preprint service for psychology.',
    ),
    el(
      'div',
      { display: 'flex', flexGrow: 1, alignItems: 'flex-end', justifyContent: 'space-between' },
      [
        el('div', { display: 'flex', flexDirection: 'column', width: 560 }, [
          el(
            'div',
            { display: 'block', fontSize: 26, lineHeight: 1.35, color: SOFT },
            'Operated by the Society for the Improvement of Psychological Science.',
          ),
          ...(total
            ? [
                el(
                  'div',
                  { display: 'flex', fontSize: 22, color: MUTED, marginTop: 10 },
                  `${total.toLocaleString('en-US')} preprints since 2016`,
                ),
              ]
            : []),
        ]),
        squares({ rows: 15, wide: 3, cell: 8 }),
      ],
    ),
  ])
}

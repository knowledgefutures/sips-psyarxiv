/**
 * The style tool's model: which design tokens can be tuned, their defaults (the values in
 * src/global.css `:root`), and how a choice is stored and applied.
 *
 * A choice is a set of CSS custom properties written as the inline style of <html>, which
 * outranks the stylesheet's `:root`. It is saved to localStorage so it follows the admin from
 * page to page, and index.html re-applies it before first paint. "Copy" emits the changed
 * properties as a `:root { … }` block to paste into global.css — at which point the tool's
 * defaults and the site's agree again.
 */

export const STORAGE_KEY = 'psyarxiv:tokens'

export type TokenGroup = 'Layout' | 'Color' | 'Type' | 'Space & shape'

interface Base {
  key: string
  label: string
  group: TokenGroup
  hint?: string
}

export interface ColorToken extends Base {
  kind: 'color'
  default: string
}

export interface RangeToken extends Base {
  kind: 'range'
  default: number
  min: number
  max: number
  step: number
  unit: string
}

export interface ChoiceToken extends Base {
  kind: 'choice'
  default: string
  /** Each option sets one or more custom properties. */
  options: { value: string; label: string; vars: Record<string, string>; font?: string }[]
}

export type Token = ColorToken | RangeToken | ChoiceToken

const font = (family: string, fallback: string) => `'${family}', ${fallback}`
const SANS = 'ui-sans-serif, system-ui, sans-serif'
const SERIF = 'ui-serif, Georgia, serif'

const BODY_FONTS = [
  'Source Sans 3',
  'Inter',
  'Atkinson Hyperlegible',
  'IBM Plex Sans',
  'Public Sans',
  'DM Sans',
  'Figtree',
  'Work Sans',
  'Lato',
  'Source Serif 4',
]
const DISPLAY_FONTS = [
  ['Source Sans 3', SANS],
  ['Fraunces', SERIF],
  ['Source Serif 4', SERIF],
  ['Newsreader', SERIF],
  ['Lora', SERIF],
  ['Libre Caslon Text', SERIF],
  ['Spectral', SERIF],
  ['EB Garamond', SERIF],
  ['Inter', SANS],
  ['IBM Plex Sans', SANS],
  ['DM Sans', SANS],
] as const

/**
 * The layout looks. Unlike the other tokens a look is not a CSS variable: it is the
 * `data-look` attribute on <html>, which global.css and the components read to change the
 * arrangement — the home page hero and body, the header, section titles, lists and cards.
 */
export const LOOKS = [
  { id: 'classic', label: 'Classic' },
  { id: 'editorial', label: 'Editorial' },
  { id: 'minimal', label: 'Minimal' },
  { id: 'bright', label: 'Open science' },
  { id: 'humanist', label: 'Humanist' },
  { id: 'archive', label: 'Archive' },
] as const
export type LookId = (typeof LOOKS)[number]['id']

export const TOKENS: Token[] = [
  {
    key: 'layout',
    label: 'Layout',
    group: 'Layout',
    kind: 'choice',
    default: 'classic',
    hint: 'How the home page, header, lists, and section titles are arranged.',
    options: LOOKS.map((l) => ({ value: l.id, label: l.label, vars: {} })),
  },
  // Colour
  {
    key: '--brand',
    label: 'Brand',
    group: 'Color',
    kind: 'color',
    default: '#22326c',
    hint: 'Buttons, links, and header. The other brand shades are derived from this color.',
  },
  {
    key: '--accent',
    label: 'Accent',
    group: 'Color',
    kind: 'color',
    default: '#c1272d',
    hint: 'Highlights and calls to action.',
  },
  { key: '--ink', label: 'Text', group: 'Color', kind: 'color', default: '#101733' },
  {
    key: '--ink-soft',
    label: 'Secondary text',
    group: 'Color',
    kind: 'color',
    default: '#384156',
  },
  { key: '--muted', label: 'Muted text', group: 'Color', kind: 'color', default: '#5d6474' },
  { key: '--line', label: 'Borders', group: 'Color', kind: 'color', default: '#e2e4ec' },
  { key: '--paper', label: 'Page background', group: 'Color', kind: 'color', default: '#f8f7f4' },
  { key: '--surface', label: 'Cards', group: 'Color', kind: 'color', default: '#ffffff' },
  {
    key: 'header',
    label: 'Header',
    group: 'Color',
    kind: 'choice',
    default: 'dark',
    options: [
      {
        value: 'dark',
        label: 'Deep brand',
        vars: {
          '--header-bg': 'color-mix(in oklab, var(--brand) 42%, black)',
          '--header-fg': '#ffffff',
        },
      },
      {
        value: 'brand',
        label: 'Brand',
        vars: { '--header-bg': 'var(--brand)', '--header-fg': '#ffffff' },
      },
      {
        value: 'light',
        label: 'Light',
        vars: { '--header-bg': 'var(--surface)', '--header-fg': 'var(--ink)' },
      },
    ],
  },

  // Type
  {
    key: 'body-font',
    label: 'Body font',
    group: 'Type',
    kind: 'choice',
    default: 'Source Sans 3',
    options: BODY_FONTS.map((f) => ({
      value: f,
      label: f,
      font: f,
      vars: { '--font-body': font(f, f.includes('Serif') ? SERIF : SANS) },
    })),
  },
  {
    key: 'display-font',
    label: 'Heading font',
    group: 'Type',
    kind: 'choice',
    default: 'Source Sans 3',
    options: DISPLAY_FONTS.map(([f, fb]) => ({
      value: f,
      label: f,
      font: f,
      vars: { '--font-display': font(f, fb) },
    })),
  },
  {
    key: '--root-size',
    label: 'Base size',
    group: 'Type',
    kind: 'range',
    default: 16,
    min: 14,
    max: 20,
    step: 0.5,
    unit: 'px',
    hint: 'Scales all text and rem-based spacing.',
  },
  {
    key: '--leading-body',
    label: 'Line height',
    group: 'Type',
    kind: 'range',
    default: 1.55,
    min: 1.3,
    max: 1.9,
    step: 0.05,
    unit: '',
  },
  {
    key: '--heading-weight',
    label: 'Heading weight',
    group: 'Type',
    kind: 'range',
    default: 600,
    min: 300,
    max: 800,
    step: 100,
    unit: '',
  },
  {
    key: '--heading-tracking',
    label: 'Heading letter-spacing',
    group: 'Type',
    kind: 'range',
    default: -0.01,
    min: -0.04,
    max: 0.04,
    step: 0.005,
    unit: 'em',
  },

  // Space & shape
  {
    key: '--space',
    label: 'Spacing',
    group: 'Space & shape',
    kind: 'range',
    default: 0.25,
    min: 0.2,
    max: 0.32,
    step: 0.005,
    unit: 'rem',
    hint: 'The base unit for padding, margins, and gaps.',
  },
  {
    key: '--radius-unit',
    label: 'Roundness',
    group: 'Space & shape',
    kind: 'range',
    default: 0.25,
    min: 0,
    max: 0.75,
    step: 0.025,
    unit: 'rem',
  },
  {
    key: 'buttons',
    label: 'Buttons and fields',
    group: 'Space & shape',
    kind: 'choice',
    default: 'match',
    options: [
      {
        value: 'match',
        label: 'Follow roundness',
        vars: { '--radius-button': 'calc(var(--radius-unit) * 1.5)' },
      },
      { value: 'pill', label: 'Pill', vars: { '--radius-button': '999px' } },
      { value: 'square', label: 'Square', vars: { '--radius-button': '0px' } },
    ],
  },
  {
    key: '--content-width',
    label: 'Content width',
    group: 'Space & shape',
    kind: 'range',
    default: 72,
    min: 56,
    max: 96,
    step: 2,
    unit: 'rem',
  },
  {
    key: '--shadow-strength',
    label: 'Card shadow',
    group: 'Space & shape',
    kind: 'range',
    default: 6,
    min: 0,
    max: 24,
    step: 1,
    unit: '%',
  },
]

export const TOKEN_GROUPS: TokenGroup[] = ['Layout', 'Color', 'Type', 'Space & shape']

/** Token key → chosen value (colour hex, number, or option value). Only non-defaults stored. */
export type TokenValues = Record<string, string | number>

/**
 * Whole looks to start from: each sets every token that defines its character, and the
 * controls below then tweak it. All of them meet WCAG AA on the pairs the contrast panel
 * checks (text and muted text on the page, white on brand and accent, header text, links).
 */
export interface Preset {
  id: string
  name: string
  /** One line on the feel, shown under the name. */
  feel: string
  values: TokenValues
}

export const PRESETS: Preset[] = [
  {
    id: 'classic',
    name: 'Classic',
    feel: 'Navy and crimson from the logo; Source Sans throughout',
    values: {},
  },
  {
    id: 'editorial',
    name: 'Editorial',
    feel: 'Journal style on warm paper: serif throughout, generous spacing',
    values: {
      layout: 'editorial',
      '--brand': '#6b1d2a',
      '--accent': '#9a3412',
      '--ink': '#1c1917',
      '--ink-soft': '#44403c',
      '--muted': '#5f574f',
      '--line': '#e7e0d3',
      '--paper': '#faf6ee',
      '--surface': '#fffdf8',
      header: 'light',
      'body-font': 'Source Serif 4',
      'display-font': 'Libre Caslon Text',
      '--root-size': 17,
      '--leading-body': 1.7,
      '--heading-weight': 400,
      '--heading-tracking': 0,
      '--space': 0.26,
      '--radius-unit': 0.05,
      buttons: 'square',
      '--content-width': 64,
      '--shadow-strength': 0,
    },
  },
  {
    id: 'minimal',
    name: 'Minimal',
    feel: 'Monochrome and sans-serif, compact, with a single blue accent',
    values: {
      layout: 'minimal',
      '--brand': '#111827',
      '--accent': '#1d4ed8',
      '--ink': '#0b0f19',
      '--ink-soft': '#374151',
      '--muted': '#5b6472',
      '--line': '#e5e7eb',
      '--paper': '#ffffff',
      '--surface': '#ffffff',
      header: 'light',
      'body-font': 'Inter',
      'display-font': 'Inter',
      '--root-size': 15,
      '--leading-body': 1.5,
      '--heading-weight': 700,
      '--heading-tracking': -0.025,
      '--space': 0.24,
      '--radius-unit': 0.15,
      buttons: 'match',
      '--content-width': 76,
      '--shadow-strength': 0,
    },
  },
  {
    id: 'bright',
    name: 'Open science',
    feel: 'Teal and orange, rounded corners, large legible type',
    values: {
      layout: 'bright',
      '--brand': '#0f6e66',
      '--accent': '#c2410c',
      '--ink': '#0f1f1d',
      '--ink-soft': '#2f4744',
      '--muted': '#53635f',
      '--line': '#d9e7e4',
      '--paper': '#f4f9f8',
      '--surface': '#ffffff',
      header: 'brand',
      'body-font': 'Atkinson Hyperlegible',
      'display-font': 'DM Sans',
      '--root-size': 16.5,
      '--leading-body': 1.6,
      '--heading-weight': 700,
      '--heading-tracking': -0.015,
      '--space': 0.27,
      '--radius-unit': 0.55,
      buttons: 'pill',
      '--content-width': 72,
      '--shadow-strength': 10,
    },
  },
  {
    id: 'humanist',
    name: 'Humanist',
    feel: 'Warm violet, a literary serif for headings over a soft sans',
    values: {
      layout: 'humanist',
      '--brand': '#4c2a85',
      '--accent': '#a21caf',
      '--ink': '#1d1530',
      '--ink-soft': '#3f3652',
      '--muted': '#5f5a6e',
      '--line': '#e6e2ef',
      '--paper': '#f7f6fb',
      '--surface': '#ffffff',
      header: 'brand',
      'body-font': 'Figtree',
      'display-font': 'Newsreader',
      '--root-size': 16.5,
      '--leading-body': 1.6,
      '--heading-weight': 500,
      '--heading-tracking': -0.01,
      '--space': 0.26,
      '--radius-unit': 0.4,
      buttons: 'match',
      '--content-width': 70,
      '--shadow-strength': 8,
    },
  },
  {
    id: 'archive',
    name: 'Archive',
    feel: 'Black and white, square corners, high contrast',
    values: {
      layout: 'archive',
      '--brand': '#000000',
      '--accent': '#b91c1c',
      '--ink': '#000000',
      '--ink-soft': '#1f2937',
      '--muted': '#4b5563',
      '--line': '#d1d5db',
      '--paper': '#ffffff',
      '--surface': '#ffffff',
      header: 'dark',
      'body-font': 'IBM Plex Sans',
      'display-font': 'IBM Plex Sans',
      '--root-size': 16,
      '--leading-body': 1.55,
      '--heading-weight': 600,
      '--heading-tracking': 0,
      '--space': 0.25,
      '--radius-unit': 0,
      buttons: 'square',
      '--content-width': 66,
      '--shadow-strength': 0,
    },
  },
]

/** The value a token has under a set of values (its default when unset). */
export function tokenValue(values: TokenValues, key: string): string | number | undefined {
  return values[key] ?? TOKENS.find((t) => t.key === key)?.default
}

/** The preset these values are exactly, if any (so the tool can mark it as selected). */
export function matchingPreset(values: TokenValues): Preset | null {
  return (
    PRESETS.find((p) =>
      TOKENS.every((t) => tokenValue(values, t.key) === tokenValue(p.values, t.key)),
    ) ?? null
  )
}

/** The custom properties a set of values produces, defaults omitted. */
export function toVars(values: TokenValues): Record<string, string> {
  const out: Record<string, string> = {}
  for (const t of TOKENS) {
    const v = values[t.key]
    if (v === undefined || v === t.default) continue
    if (t.kind === 'color') out[t.key] = String(v)
    else if (t.kind === 'range') out[t.key] = `${v}${t.unit}`
    else Object.assign(out, t.options.find((o) => o.value === v)?.vars ?? {})
  }
  return out
}

export function toInlineStyle(values: TokenValues): string {
  return Object.entries(toVars(values))
    .map(([k, v]) => `${k}: ${v}`)
    .join('; ')
}

/** Google Fonts the current choice needs beyond what index.html already loads. */
export function fontsFor(values: TokenValues): string[] {
  const need: string[] = []
  for (const t of TOKENS) {
    if (t.kind !== 'choice') continue
    const opt = t.options.find((o) => o.value === (values[t.key] ?? t.default))
    if (opt?.font && opt.font !== 'Source Sans 3') need.push(opt.font)
  }
  return need
}

export function loadFonts(families: string[]) {
  for (const f of families) {
    const id = `font-${f.replace(/\s+/g, '-')}`
    if (document.getElementById(id)) continue
    const link = document.createElement('link')
    link.id = id
    link.rel = 'stylesheet'
    // Readable by script, so feedback snapshots can embed the font (FeedbackButton).
    link.crossOrigin = 'anonymous'
    link.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(f).replace(/%20/g, '+')}:wght@300;400;500;600;700;800&display=swap`
    document.head.appendChild(link)
  }
}

/** The layout look a set of values selects. */
export function lookOf(values: TokenValues): LookId {
  const v = String(values['layout'] ?? 'classic')
  return (LOOKS.some((l) => l.id === v) ? v : 'classic') as LookId
}

export function applyTokens(values: TokenValues) {
  const css = toInlineStyle(values)
  if (css) document.documentElement.setAttribute('style', css)
  else document.documentElement.removeAttribute('style')
  document.documentElement.dataset['look'] = lookOf(values)
  // The Archive look sets dates, counts and labels in a monospace face.
  loadFonts([...fontsFor(values), ...(lookOf(values) === 'archive' ? ['IBM Plex Mono'] : [])])
}

export function loadTokens(): TokenValues {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as {
      values?: TokenValues
    } | null
    return raw?.values ?? {}
  } catch {
    return {}
  }
}

export function saveTokens(values: TokenValues) {
  try {
    const css = toInlineStyle(values)
    const look = lookOf(values)
    if (!css && look === 'classic') localStorage.removeItem(STORAGE_KEY)
    else localStorage.setItem(STORAGE_KEY, JSON.stringify({ values, css, look }))
  } catch {
    // Private mode or storage full: the change still applies to this page.
  }
}

/** What "Copy" puts on the clipboard: a block for global.css, plus the values to re-import. */
export function exportTokens(values: TokenValues, startedFrom?: string | null): string {
  const vars = toVars(values)
  const changed = Object.entries(values).filter(
    ([k, v]) => TOKENS.find((t) => t.key === k)?.default !== v,
  )
  if (!changed.length) return '/* No changes from the defaults in src/global.css. */'
  const lines = Object.entries(vars).map(([k, v]) => `  ${k}: ${v};`)
  const preset = startedFrom ? PRESETS.find((p) => p.id === startedFrom) : null
  const exact = matchingPreset(values)
  return [
    '/* PsyArXiv style tool: replace these in src/global.css :root */',
    ...(exact
      ? [`/* The "${exact.name}" look, unchanged. */`]
      : preset
        ? [`/* Started from the "${preset.name}" look, then adjusted. */`]
        : []),
    ':root {',
    ...lines,
    '}',
    ...(lookOf(values) !== 'classic'
      ? [
          '',
          `/* Layout: "${lookOf(values)}". Set it as the default data-look on <html> (index.html). */`,
        ]
      : []),
    '',
    `/* style-tool values: ${JSON.stringify(Object.fromEntries(changed))} */`,
  ].join('\n')
}

/** Read values back from a pasted export (the JSON comment), for sharing a look. */
export function importTokens(text: string): TokenValues | null {
  const m = /style-tool values:\s*(\{.*\})/.exec(text)
  try {
    const v = JSON.parse(m ? m[1]! : text) as TokenValues
    return typeof v === 'object' && v ? v : null
  } catch {
    return null
  }
}

// --- WCAG contrast (crum A1) ---------------------------------------------

function hexToRgb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return null
  let h = m[1]!
  if (h.length === 3)
    h = h
      .split('')
      .map((c) => c + c)
      .join('')
  const n = parseInt(h, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function luminance([r, g, b]: [number, number, number]): number {
  const f = (c: number) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}

/** Contrast ratio of two colours as the browser resolved them (`rgb(…)` or hex). */
export function contrast(a: string, b: string): number | null {
  const parse = (s: string) => {
    const rgb = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/.exec(s)
    if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])] as [number, number, number]
    return hexToRgb(s)
  }
  const x = parse(a)
  const y = parse(b)
  if (!x || !y) return null
  const [l1, l2] = [luminance(x), luminance(y)].sort((p, q) => q - p) as [number, number]
  return (l1 + 0.05) / (l2 + 0.05)
}

/**
 * Resolve a CSS colour expression (custom properties, color-mix) to `rgb(…)`. The computed
 * style resolves the variables but may answer in oklab() or color(srgb …), so it is painted
 * onto a 1×1 canvas and read back as bytes.
 */
export function resolveColor(expr: string): string {
  const el = document.createElement('span')
  el.style.color = expr
  el.style.display = 'none'
  document.body.appendChild(el)
  const computed = getComputedStyle(el).color
  el.remove()
  const ctx = document.createElement('canvas').getContext('2d')
  if (!ctx) return computed
  ctx.fillStyle = computed
  ctx.fillRect(0, 0, 1, 1)
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
  return `rgb(${r}, ${g}, ${b})`
}

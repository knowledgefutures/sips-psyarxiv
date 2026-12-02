/**
 * The old blog (blog.psyarxiv.com, WordPress) as rows for `news_posts`: each post's HTML turned
 * into the Markdown the staff editor writes, its images copied into `public/images/news/`.
 * Run once to write the seed migration; kept as the record of how the posts were converted.
 *
 *   curl -s 'https://blog.psyarxiv.com/wp-json/wp/v2/posts?per_page=100&_embed=author,wp:term' > wp.json
 *   node tools/news/from-wordpress.ts wp.json > rows.sql
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

import TurndownService from 'turndown'
import { gfm } from 'turndown-plugin-gfm'

import { normalizeNewsMarkdown } from '../../src/shared/news-markdown.ts'

const IMAGE_DIR = 'public/images/news'

/** WordPress usernames that aren't how the people sign. */
const AUTHOR_NAMES: Record<string, string> = { jeffhughes: 'Jeff Hughes' }
const DROPPED_TAGS = new Set(['uncategorized', '3'])

/**
 * The WordPress database lost bytes somewhere in its past: a curly quote or dash kept only its
 * low byte (U+2019 became 0x19), and non-breaking spaces became "?" between words. Text only,
 * never inside a tag, so a URL's query string is left alone.
 */
export function repairText(html: string): string {
  return html
    .split(/(<[^>]+>)/)
    .map((part, i) =>
      i % 2
        ? part
        : part
            // oxlint-disable-next-line no-control-regex -- the damaged bytes are control characters
            .replace(/[\x10-\x1f]/g, (ch) => String.fromCharCode(0x2000 + ch.charCodeAt(0)))
            // Prose never puts a question mark after a space.
            .replace(/(^|(?<=\s))\?+(?=[A-Za-z\s]|$)/g, '')
            .replace(/(?<=[A-Za-z0-9.,;:)’”-])\?(?=[A-Za-z(“‘])/g, ' '),
    )
    .join('')
}

/** A table with no header row gets its first row as one; Markdown tables need it. */
function headTables(html: string): string {
  return html.replace(
    /<table([^>]*)>([\s\S]*?)<\/table>/g,
    (whole, attrs: string, inner: string) => {
      if (/<th[\s>]/.test(inner)) return whole
      const fixed = inner.replace(
        /<tr([^>]*)>([\s\S]*?)<\/tr>/,
        (_r, a: string, cells: string) =>
          `<thead><tr${a}>${cells.replace(/<(\/?)td/g, '<$1th')}</tr></thead>`,
      )
      return `<table${attrs}>${fixed}</table>`
    },
  )
}

export function wordpressToMarkdown(html: string, imageUrl: (src: string) => string): string {
  const td = new TurndownService({
    headingStyle: 'atx',
    bulletListMarker: '-',
    codeBlockStyle: 'fenced',
    emDelimiter: '*',
  })
  td.use(gfm)
  td.addRule('figcaption', {
    filter: 'figcaption',
    replacement: (content) => (content.trim() ? `\n\n*${content.trim()}*\n\n` : ''),
  })
  td.addRule('sup', { filter: 'sup', replacement: (content) => content })
  // The GFM plugin's cell, with a pipe in the text escaped so it doesn't split the cell.
  td.addRule('tableCell', {
    filter: ['th', 'td'],
    replacement: (content, node) => {
      const first = Array.prototype.indexOf.call(node.parentNode!.childNodes, node) === 0
      const text = content
        .replace(/\|/g, '\\|')
        .replace(/\n+/g, ' ')
        .replace(/\s+;/g, ';')
        .replace(/[;\s]+$/, '')
        .trim()
      return `${first ? '| ' : ' '}${text} |`
    },
  })
  // A line break inside a table cell would end the row; the lines it divided become a list.
  td.addRule('cellBreak', {
    filter: (node) => node.nodeName === 'BR' && !!node.closest('td, th'),
    replacement: () => '; ',
  })
  td.addRule('image', {
    filter: 'img',
    replacement: (_content, node) => {
      const src = (node as HTMLElement).getAttribute('src') ?? ''
      if (!src) return ''
      const alt = ((node as HTMLElement).getAttribute('alt') ?? '').replace(/[[\]]/g, '')
      return `![${alt}](${imageUrl(src)})`
    },
  })
  // The post title is the page's h1; headings inside a post start at h2.
  td.addRule('heading', {
    filter: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'],
    replacement: (content, node) => {
      const level = Math.min(4, Math.max(2, Number(node.nodeName[1])))
      return `\n\n${'#'.repeat(level)} ${content.trim()}\n\n`
    },
  })
  const md = td
    .turndown(headTables(repairText(html)))
    .replace(/ /g, ' ')
    .replace(/\n{3,}/g, '\n\n')
  return normalizeNewsMarkdown(md)
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ' }
const decode = (s: string) =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_m, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_m, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&(\w+);/g, (m, n: string) => ENTITIES[n] ?? m)

/** `2018/03/Costello_ProfilePic-300x300.jpg` → `2018-03-costello-profilepic-300x300.jpg`. */
export function imageName(src: string): string {
  const u = new URL(src)
  const path = u.pathname.replace(/^\/wp-content\/uploads\//, '')
  const base = (u.hostname.endsWith('psyarxiv.com') ? path : `${u.hostname}-${path}`)
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, '-')
    .replace(/^-|-$/g, '')
  return /\.(png|jpe?g|gif|webp)$/.test(base) ? base : `${base}.jpg`
}

const q = (v: string | null) => (v == null ? 'NULL' : `'${v.replace(/'/g, "''")}'`)
const sqlTime = (iso: string) => iso.replace('T', ' ').slice(0, 19)

interface WpPost {
  slug: string
  date_gmt: string
  modified_gmt: string
  title: { rendered: string }
  content: { rendered: string }
  _embedded?: { author?: { name?: string }[]; 'wp:term'?: { name: string }[][] }
}

/** Copies an image here; false when its host can't be reached, and the post keeps the link. */
async function copyImage(src: string, name: string): Promise<boolean> {
  try {
    const url = src.replace(/ /g, '%20').replace(/ /g, '%E2%80%AF')
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000) })
    if (!res.ok) throw new Error(String(res.status))
    writeFileSync(`${IMAGE_DIR}/${name}`, Buffer.from(await res.arrayBuffer()))
    return true
  } catch (err) {
    console.error(`kept the link: ${src} (${String(err)})`)
    return false
  }
}

async function main(file: string) {
  const posts = (JSON.parse(readFileSync(file, 'utf8')) as WpPost[]).sort((a, b) =>
    a.date_gmt.localeCompare(b.date_gmt),
  )
  mkdirSync(IMAGE_DIR, { recursive: true })
  const copied = new Map<string, string>()
  for (const p of posts) {
    for (const [, src] of p.content.rendered.matchAll(/<img[^>]+src="([^"]+)"/g)) {
      const url = decode(src!)
      if (copied.has(url)) continue
      const name = imageName(url)
      copied.set(url, (await copyImage(url, name)) ? `/images/news/${name}` : url)
    }
  }
  for (const p of posts) {
    const body = wordpressToMarkdown(p.content.rendered, (src) => copied.get(decode(src)) ?? src)
    const author = p._embedded?.author?.[0]?.name ?? null
    const tags = (p._embedded?.['wp:term'] ?? [])
      .flat()
      .map((t) => decode(t.name))
      .filter((t) => !DROPPED_TAGS.has(t.toLowerCase()))
    console.log(
      `INSERT INTO news_posts (id, slug, title, body, author_name, tags, published_at, created_at, updated_at) VALUES (${[
        q(crypto.randomUUID()),
        q(p.slug),
        q(decode(p.title.rendered)),
        q(body),
        q(author ? (AUTHOR_NAMES[author] ?? author) : null),
        q(JSON.stringify([...new Set(tags)])),
        q(sqlTime(p.date_gmt)),
        q(sqlTime(p.date_gmt)),
        q(sqlTime(p.modified_gmt)),
      ].join(', ')});`,
    )
    console.log('--> statement-breakpoint')
  }
}

if (process.argv[1]?.endsWith('from-wordpress.ts')) await main(process.argv[2]!)

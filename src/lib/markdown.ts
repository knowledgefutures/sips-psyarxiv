/**
 * Markdown to HTML, in one place: news posts, the pages in src/content, and Markdown manuscripts
 * shown in the page. Output is sanitized with DOMPurify before it reaches the DOM. Imported only
 * by pages that show Markdown, so marked and DOMPurify stay out of the first page's code.
 */
import DOMPurify from 'dompurify'
import { Marked, marked, type Tokens } from 'marked'

/** HTML made safe to put in the page. */
export function sanitize(html: string): string {
  return DOMPurify.sanitize(html)
}

/** Markdown (GitHub's flavor) as safe HTML. */
export function markdownHtml(markdown: string): string {
  return sanitize(marked.parse(markdown, { async: false, gfm: true }))
}

const EXPLICIT_ID = /\s*\{#([a-z0-9-]+)\}\s*$/

/** A heading's id from its text: `What is a preprint?` → `what-is-a-preprint`. */
export function headingId(text: string): string {
  return text
    .toLowerCase()
    .replace(/<[^>]+>/g, '')
    .replace(/&[a-z]+;|&#\d+;/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

export interface Heading {
  depth: number
  id: string
  text: string
}

/**
 * Markdown to HTML with ids on headings, and the headings for a list of contents. Headings get
 * the id of their text, or one written at the end (`## Decision appeals {#appeals}`), which stays
 * put when the wording changes. Not sanitized, so it runs without a DOM: pass the html through
 * `sanitize` before showing it.
 */
export function renderMarkdown(body: string): { html: string; headings: Heading[] } {
  const md = new Marked()
  const tokens = md.lexer(body)
  const headings: Heading[] = []
  const ids = new Map<Tokens.Heading, string>()
  const used = new Set<string>()
  md.walkTokens(tokens, (t) => {
    if (t.type !== 'heading') return
    const h = t as Tokens.Heading
    const explicit = EXPLICIT_ID.exec(h.text)
    const text = h.text.replace(EXPLICIT_ID, '')
    let id = explicit?.[1] ?? headingId(text)
    for (let n = 2; used.has(id); n++) id = `${explicit?.[1] ?? headingId(text)}-${n}`
    used.add(id)
    if (explicit) {
      // Drop the {#id} from what is shown.
      h.text = text
      const last = h.tokens.at(-1)
      if (last && 'text' in last) last.text = last.text.replace(EXPLICIT_ID, '')
      if (last && 'raw' in last) last.raw = last.raw.replace(EXPLICIT_ID, '')
    }
    ids.set(h, id)
    headings.push({ depth: h.depth, id, text })
  })
  md.use({
    renderer: {
      heading(this: { parser: { parseInline: (t: Tokens.Heading['tokens']) => string } }, h) {
        const id = ids.get(h as Tokens.Heading) ?? headingId(h.text)
        return `<h${h.depth} id="${id}">${this.parser.parseInline(h.tokens)}</h${h.depth}>\n`
      },
    },
  })
  return { html: md.parser(tokens), headings }
}

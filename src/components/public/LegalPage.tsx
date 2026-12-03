/**
 * Pages kept as Markdown in src/content: the terms of service, the privacy policy, the FAQ, and the
 * policies. New text goes in by replacing the file (and its `updated` date) and deploying.
 *
 * Headings get ids so a section can be linked: the slug of their text, or an id written at the
 * end of the heading (`## Decision appeals {#appeals}`), which stays put when the wording changes.
 */
import DOMPurify from 'dompurify'
import { Marked, type Tokens } from 'marked'
import { useEffect, useMemo } from 'react'

import { Page, PageHeader } from '~/components/ui'
import { parseFrontMatter } from '~/shared/front-matter'

import { DocLayout } from './DocLayout'

function longDate(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric' })
}

const EXPLICIT_ID = /\s*\{#([a-z0-9-]+)\}\s*$/

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/<[^>]+>/g, '')
    .replace(/&[a-z]+;|&#\d+;/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

interface Heading {
  depth: number
  id: string
  text: string
}

/** Markdown to HTML with ids on headings, and the headings for a list of contents. */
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
    let id = explicit?.[1] ?? slugify(text)
    for (let n = 2; used.has(id); n++) id = `${explicit?.[1] ?? slugify(text)}-${n}`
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
        const id = ids.get(h as Tokens.Heading) ?? slugify(h.text)
        return `<h${h.depth} id="${id}">${this.parser.parseInline(h.tokens)}</h${h.depth}>\n`
      },
    },
  })
  // Not yet sanitized: the page does that, where there is a DOM.
  return { html: md.parser(tokens), headings }
}

export function LegalPage({
  source,
  contents,
}: {
  source: string
  /**
   * List the page's sections: its h2s in a left sidebar (`sections`), or its h2s with the h3s
   * under them at the top (`questions`, for headings too long for a sidebar).
   */
  contents?: 'sections' | 'questions'
}) {
  const { meta, html, headings } = useMemo(() => {
    const { meta, body } = parseFrontMatter(source)
    const { html, headings } = renderMarkdown(body)
    return { meta, html: DOMPurify.sanitize(html), headings }
  }, [source])
  // The page renders after the route loads, so the browser's own jump to #section misses it.
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1))
    if (id) document.getElementById(id)?.scrollIntoView()
  }, [html])
  const listed = headings.filter(
    (h) => h.depth === 2 || (contents === 'questions' && h.depth === 3),
  )
  const header = (
    <PageHeader
      eyebrow="About"
      title={meta.title ?? ''}
      subtitle={meta.updated ? `Last updated ${longDate(meta.updated)}` : undefined}
    />
  )
  const body = <div className="prose-body" dangerouslySetInnerHTML={{ __html: html }} />
  if (contents === 'sections') {
    return (
      <DocLayout header={header} sections={listed}>
        {body}
      </DocLayout>
    )
  }
  return (
    <Page width="reading">
      {header}
      {contents && listed.length ? (
        <nav aria-labelledby="contents-h" className="card mb-8 p-5">
          <h2 id="contents-h" className="text-ink mb-2 text-base font-semibold">
            Contents
          </h2>
          <Contents headings={listed} />
        </nav>
      ) : null}
      {body}
    </Page>
  )
}

function Contents({ headings }: { headings: Heading[] }) {
  // Group h3s under the h2 before them.
  const groups: { h: Heading; children: Heading[] }[] = []
  for (const h of headings) {
    if (h.depth === 2 || !groups.length) groups.push({ h, children: [] })
    else groups.at(-1)!.children.push(h)
  }
  return (
    <ul className="space-y-1 text-sm">
      {groups.map(({ h, children }) => (
        <li key={h.id}>
          <a className="link" href={`#${h.id}`}>
            {h.text}
          </a>
          {children.length ? (
            <ul className="border-line mt-1 mb-2 ml-1 space-y-1 border-l pl-4">
              {children.map((c) => (
                <li key={c.id}>
                  <a className="link" href={`#${c.id}`}>
                    {c.text}
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
        </li>
      ))}
    </ul>
  )
}

/**
 * Pages kept as Markdown in src/content: the terms of service, the privacy policy, the FAQ, and the
 * policies. New text goes in by replacing the file (and its `updated` date) and deploying. Every
 * heading can be linked (`renderMarkdown`, src/lib/markdown.ts).
 */
import { useEffect, useMemo } from 'react'

import { Page, PageHeader } from '~/components/ui'
import { renderMarkdown, sanitize, type Heading } from '~/lib/markdown'
import { parseFrontMatter } from '~/shared/front-matter'

import { DocLayout } from './DocLayout'

function longDate(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric' })
}

export function MarkdownPage({
  source,
  contents,
  eyebrow,
}: {
  source: string
  /** A word above the title naming the section the page is in ("About"). */
  eyebrow?: string
  /**
   * List the page's sections: its h2s in a left sidebar (`sections`), or its h2s with the h3s
   * under them at the top (`questions`, for headings too long for a sidebar).
   */
  contents?: 'sections' | 'questions'
}) {
  const { meta, html, headings } = useMemo(() => {
    const { meta, body } = parseFrontMatter(source)
    const { html, headings } = renderMarkdown(body)
    return { meta, html: sanitize(html), headings }
  }, [source])
  // The page renders after the route loads, so the browser's own jump to #section misses it.
  useEffect(() => {
    let id = ''
    try {
      id = decodeURIComponent(window.location.hash.slice(1))
    } catch {
      // A fragment that isn't valid percent-encoding names no section.
    }
    if (id) document.getElementById(id)?.scrollIntoView()
  }, [html])
  const listed = headings.filter(
    (h) => h.depth === 2 || (contents === 'questions' && h.depth === 3),
  )
  const header = (
    <PageHeader
      eyebrow={eyebrow}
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

/**
 * The terms of use and the privacy policy: Markdown in src/content, so the attorneys' text goes
 * in by replacing the file (and its `updated` date) and deploying.
 */
import DOMPurify from 'dompurify'
import { marked } from 'marked'
import { useMemo } from 'react'

import { Page, PageHeader } from '~/components/ui'
import { parseFrontMatter } from '~/shared/front-matter'

function longDate(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric' })
}

export function LegalPage({ source }: { source: string }) {
  const { meta, html } = useMemo(() => {
    const { meta, body } = parseFrontMatter(source)
    return { meta, html: DOMPurify.sanitize(marked.parse(body, { async: false })) }
  }, [source])
  return (
    <Page width="reading">
      <PageHeader
        eyebrow="About"
        title={meta.title ?? ''}
        subtitle={meta.updated ? `Last updated ${longDate(meta.updated)}` : undefined}
      />
      <div className="prose-body" dangerouslySetInnerHTML={{ __html: html }} />
    </Page>
  )
}

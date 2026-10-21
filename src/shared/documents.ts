/**
 * What kind of document a manuscript is, from its type or its name: the Worker uses it for
 * `viewUrl` and `citation_pdf_url`, the site to choose how to show the file.
 */
export type DocumentKind = 'pdf' | 'text' | 'docx' | 'markdown' | 'other'

export function documentKind(
  mime: string | null | undefined,
  name: string | null | undefined,
): DocumentKind {
  const ext = name?.includes('.') ? (name.split('.').pop()?.toLowerCase() ?? '') : ''
  if (mime === 'application/pdf' || ext === 'pdf') return 'pdf'
  if (
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    ext === 'docx'
  )
    return 'docx'
  if (mime === 'text/markdown' || ext === 'md' || ext === 'markdown') return 'markdown'
  if (mime === 'text/plain' || ext === 'txt') return 'text'
  return 'other'
}

/** Shown by the browser itself (PDF, plain text) or converted in the page (Word, Markdown). */
export function isViewable(kind: DocumentKind): boolean {
  return kind !== 'other'
}

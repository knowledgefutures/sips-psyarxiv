/**
 * A manuscript shown in the page, whatever its format: PDFs and plain text in the browser's own
 * viewer; Word (.docx) and Markdown converted to HTML in the browser (mammoth, marked). The
 * converters load only when such a file is opened.
 *
 * Converted HTML is the author's content, shown to moderators, so it is sanitised (DOMPurify)
 * and rendered in a sandboxed frame with no script and a policy that loads nothing from outside
 * (images embedded in a .docx come through as data URLs). Old .doc, .odt and anything else are
 * offered as a download.
 */
import { Download, Loader2 } from 'lucide-react'
import { useEffect, useState } from 'react'

export type DocumentKind = 'pdf' | 'text' | 'docx' | 'markdown' | 'other'

export function documentKind(mime: string | null | undefined, name: string | null | undefined) {
  const ext = name?.split('.').pop()?.toLowerCase() ?? ''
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

/** The frame's whole document: a strict policy, reading styles, and the sanitised body. */
function frameDoc(body: string): string {
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<style>
  body { font: 16px/1.6 Georgia, 'Times New Roman', serif; color: #1f2937; max-width: 46rem;
    margin: 0 auto; padding: 2rem 1.5rem 4rem; background: #fff; }
  h1, h2, h3, h4 { font-family: system-ui, sans-serif; line-height: 1.3; margin: 1.6em 0 0.5em; }
  h1 { font-size: 1.6rem } h2 { font-size: 1.3rem } h3 { font-size: 1.1rem }
  p { margin: 0 0 0.9em } img { max-width: 100%; height: auto }
  table { border-collapse: collapse; margin: 1em 0; font-size: 0.9em }
  td, th { border: 1px solid #d1d5db; padding: 0.3em 0.5em; vertical-align: top }
  pre, code { font: 0.88em/1.5 ui-monospace, monospace; background: #f3f4f6 }
  pre { padding: 0.8em; overflow-x: auto; white-space: pre-wrap }
  blockquote { border-left: 3px solid #d1d5db; margin: 1em 0; padding-left: 1em; color: #4b5563 }
  a { color: #1d4ed8 }
</style></head><body>${body}</body></html>`
}

async function convert(url: string, kind: 'docx' | 'markdown') {
  const res = await fetch(url, { credentials: 'same-origin' })
  if (!res.ok) throw new Error(`The file could not be loaded (HTTP ${res.status}).`)
  const { default: DOMPurify } = await import('dompurify')
  if (kind === 'docx') {
    const mammoth = await import('mammoth/mammoth.browser')
    const out = await mammoth.convertToHtml({ arrayBuffer: await res.arrayBuffer() })
    return {
      html: DOMPurify.sanitize(out.value),
      warnings: out.messages.filter((m) => m.type === 'warning').length,
    }
  }
  const { marked } = await import('marked')
  return { html: DOMPurify.sanitize(await marked.parse(await res.text())), warnings: 0 }
}

export function DocumentPreview({
  url,
  mime,
  name,
  title,
  className = '',
}: {
  url: string
  mime: string | null | undefined
  name: string | null | undefined
  title: string
  className?: string
}) {
  const kind = documentKind(mime, name)
  // The result is kept with the URL it belongs to, so a new file reads as loading until its
  // own conversion lands.
  const [result, setResult] = useState<
    | { url: string; status: 'ready'; html: string; warnings: number }
    | { url: string; status: 'error'; message: string }
    | null
  >(null)
  const state = result?.url === url ? result : { status: 'loading' as const }

  useEffect(() => {
    if (kind !== 'docx' && kind !== 'markdown') return
    let live = true
    convert(url, kind).then(
      (r) => live && setResult({ url, status: 'ready', ...r }),
      (e: unknown) =>
        live &&
        setResult({ url, status: 'error', message: e instanceof Error ? e.message : String(e) }),
    )
    return () => {
      live = false
    }
  }, [url, kind])

  if (kind === 'pdf' || kind === 'text') {
    return (
      <iframe
        title={title}
        src={kind === 'pdf' ? `${url}#view=FitH` : url}
        className={`bg-paper w-full ${className}`}
      />
    )
  }

  if (kind === 'other' || state.status === 'error') {
    return (
      <div
        className={`text-ink-soft flex flex-col items-center justify-center gap-3 p-8 text-center text-sm ${className}`}
      >
        <p>
          {state.status === 'error' && kind !== 'other'
            ? `This file could not be converted for reading. ${state.message}`
            : `This file type (${name?.split('.').pop() ?? mime ?? 'unknown'}) cannot be displayed in the browser.`}
        </p>
        <a className="btn btn-secondary btn-sm" href={url}>
          <Download className="h-3.5 w-3.5" aria-hidden="true" /> Download to read
        </a>
        {kind === 'other' ? (
          <p className="text-muted text-xs">
            Word (.docx), Markdown, PDF, and plain text are shown here. Older .doc and OpenDocument
            files need to be downloaded.
          </p>
        ) : null}
      </div>
    )
  }

  if (state.status === 'loading') {
    return (
      <div
        role="status"
        className={`text-muted flex items-center justify-center gap-2 p-8 text-sm ${className}`}
      >
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Converting{' '}
        {kind === 'docx' ? 'the Word file' : 'the Markdown file'} for reading…
      </div>
    )
  }

  return (
    <div className={`flex min-h-0 flex-col ${className}`}>
      <p className="border-line bg-paper text-muted border-b px-3 py-1.5 text-xs">
        Converted from {kind === 'docx' ? 'Word' : 'Markdown'} for reading. Layout, fonts, and page
        breaks may differ from the original
        {state.warnings
          ? `; ${state.warnings} element${state.warnings === 1 ? ' was' : 's were'} simplified`
          : ''}
        .
      </p>
      <iframe
        title={title}
        sandbox=""
        srcDoc={frameDoc(state.html)}
        className="min-h-0 w-full flex-1 bg-white"
      />
    </div>
  )
}

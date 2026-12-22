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

/**
 * What a new manuscript may be, for a new submission or a new version: PDF or Word (.docx), and
 * Markdown or plain text, which the preview also shows. Old Word .doc and OpenDocument .odt are
 * refused (SIPS, 2026-12-11): a browser can't show them, so moderators and readers had to
 * download them. Those already in the catalog stay, as downloads.
 */
export const UPLOAD_TYPES: Record<string, string> = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'text/markdown': 'md',
  'text/plain': 'txt',
}

export const UPLOAD_EXTENSIONS = Object.values(UPLOAD_TYPES)

export const UPLOAD_REFUSED =
  'Please upload a .docx or PDF file. Older .doc files can be saved as .docx from Word.'

/**
 * The type to store a new manuscript as, from its own type or else its extension; null when it
 * may not be uploaded. A .doc or .odt name is refused whatever type it claims.
 */
export function uploadType(
  mime: string | null | undefined,
  name: string | null | undefined,
): string | null {
  const ext = name?.includes('.') ? (name.split('.').pop()?.toLowerCase() ?? '') : ''
  if (ext === 'doc' || ext === 'odt') return null
  if (mime && UPLOAD_TYPES[mime]) return mime
  return Object.entries(UPLOAD_TYPES).find(([, e]) => e === ext)?.[0] ?? null
}

export const UPLOAD_MISMATCH =
  'This file is not what its name says it is. Please export it again as a .docx or PDF file.'

/**
 * Whether a file's first bytes are what `uploadType` took it for: a PDF's header is within its
 * first 1024 bytes, a .docx is a ZIP archive, and text is neither, nor an old Office file. Files
 * are stored once by content with one type, so the type has to be the content's own.
 */
export function matchesType(mime: string, bytes: Uint8Array): boolean {
  const start = String.fromCharCode(...bytes.subarray(0, 1024))
  const actual = start.includes('%PDF-')
    ? 'pdf'
    : start.startsWith('PK\x03\x04')
      ? 'docx'
      : start.startsWith('\xd0\xcf\x11\xe0')
        ? 'doc'
        : 'text'
  const claimed = UPLOAD_TYPES[mime]
  return actual === (claimed === 'pdf' || claimed === 'docx' ? claimed : 'text')
}

/**
 * An old Word .doc or OpenDocument .odt, by its name, or by its type when the name says nothing
 * we know: what a draft may not be submitted with (a file uploaded before the rule, or carried
 * into a new version from one).
 */
export function isOldDocument(
  mime: string | null | undefined,
  name: string | null | undefined,
): boolean {
  const ext = name?.includes('.') ? (name.split('.').pop()?.toLowerCase() ?? '') : ''
  if (ext === 'doc' || ext === 'odt') return true
  if (UPLOAD_EXTENSIONS.includes(ext)) return false
  return mime === 'application/msword' || mime === 'application/vnd.oasis.opendocument.text'
}

/** Shown by the browser itself (PDF, plain text) or converted in the page (Word, Markdown). */
export function isViewable(kind: DocumentKind): boolean {
  return kind !== 'other'
}

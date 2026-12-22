// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { isOldDocument, matchesType, uploadType } from './documents'

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

describe('what a new manuscript may be', () => {
  it('takes PDF, .docx, Markdown and plain text', () => {
    expect(uploadType('application/pdf', 'paper.pdf')).toBe('application/pdf')
    expect(uploadType(DOCX, 'paper.docx')).toBe(DOCX)
    expect(uploadType('', 'paper.DOCX')).toBe(DOCX)
    expect(uploadType('', 'notes.md')).toBe('text/markdown')
    expect(uploadType('text/plain', 'notes.txt')).toBe('text/plain')
  })

  it('refuses .doc and .odt, whatever type they claim', () => {
    expect(uploadType('application/msword', 'paper.doc')).toBeNull()
    expect(uploadType('application/vnd.oasis.opendocument.text', 'paper.odt')).toBeNull()
    expect(uploadType('application/pdf', 'paper.doc')).toBeNull()
    expect(uploadType('application/msword', 'paper')).toBeNull()
    expect(uploadType('application/rtf', 'paper.rtf')).toBeNull()
  })

  it('is what its first bytes say', () => {
    const bytes = (s: string) => Uint8Array.from(s, (ch) => ch.charCodeAt(0))
    const pdf = bytes('%PDF-1.7 and so on')
    const docx = bytes('PK\x03\x04 and so on')
    const text = bytes('# A paper')
    expect(matchesType('application/pdf', pdf)).toBe(true)
    // Some PDFs open with other bytes before the header.
    expect(matchesType('application/pdf', bytes('\n\n%PDF-1.4'))).toBe(true)
    expect(matchesType(DOCX, docx)).toBe(true)
    expect(matchesType('text/plain', text)).toBe(true)
    expect(matchesType('text/markdown', text)).toBe(true)
    expect(matchesType('text/plain', bytes('\xff\xfeA\0'))).toBe(true)
    for (const other of ['text/plain', 'text/markdown', DOCX])
      expect(matchesType(other, pdf)).toBe(false)
    expect(matchesType('text/plain', docx)).toBe(false)
    expect(matchesType('application/pdf', text)).toBe(false)
    expect(matchesType('text/plain', bytes('\xd0\xcf\x11\xe0'))).toBe(false)
  })

  it('knows an old document already on a draft', () => {
    expect(isOldDocument('application/msword', 'paper.doc')).toBe(true)
    expect(isOldDocument('application/octet-stream', 'paper.odt')).toBe(true)
    expect(isOldDocument('application/msword', 'manuscript')).toBe(true)
    expect(isOldDocument('application/msword', 'paper.docx')).toBe(false)
    expect(isOldDocument('application/octet-stream', 'manuscript')).toBe(false)
    expect(isOldDocument('application/pdf', 'paper.pdf')).toBe(false)
  })
})

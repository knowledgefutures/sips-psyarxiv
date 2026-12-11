// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { isOldDocument, uploadType } from './documents'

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

  it('knows an old document already on a draft', () => {
    expect(isOldDocument('application/msword', 'paper.doc')).toBe(true)
    expect(isOldDocument('application/octet-stream', 'paper.odt')).toBe(true)
    expect(isOldDocument('application/msword', 'manuscript')).toBe(true)
    expect(isOldDocument('application/msword', 'paper.docx')).toBe(false)
    expect(isOldDocument('application/octet-stream', 'manuscript')).toBe(false)
    expect(isOldDocument('application/pdf', 'paper.pdf')).toBe(false)
  })
})

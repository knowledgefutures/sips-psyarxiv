// @vitest-environment happy-dom
import mammoth from 'mammoth'
import { describe, expect, it } from 'vitest'

import { withNotes } from './docx-notes'
import { sanitize } from './markdown'

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (const b of bytes) {
    crc ^= b
    for (let k = 0; k < 8; k++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1
  }
  return (crc ^ 0xffffffff) >>> 0
}

/** A zip of text files, stored without compression: enough for a .docx. */
function zip(entries: Record<string, string>): Uint8Array {
  const enc = new TextEncoder()
  const body: number[] = []
  const central: number[] = []
  const u16 = (a: number[], n: number) => a.push(n & 0xff, (n >>> 8) & 0xff)
  const u32 = (a: number[], n: number) => {
    u16(a, n & 0xffff)
    u16(a, n >>> 16)
  }
  let count = 0
  for (const [file, text] of Object.entries(entries)) {
    const name = enc.encode(file)
    const data = enc.encode(text)
    const crc = crc32(data)
    const offset = body.length
    // Local header: version, flags, method (stored), time, date (1980-01-01).
    u32(body, 0x04034b50)
    for (const n of [20, 0, 0, 0, 0x21]) u16(body, n)
    u32(body, crc)
    u32(body, data.length)
    u32(body, data.length)
    u16(body, name.length)
    u16(body, 0)
    body.push(...name, ...data)
    u32(central, 0x02014b50)
    for (const n of [20, 20, 0, 0, 0, 0x21]) u16(central, n)
    u32(central, crc)
    u32(central, data.length)
    u32(central, data.length)
    for (const n of [name.length, 0, 0, 0, 0]) u16(central, n)
    u32(central, 0)
    u32(central, offset)
    central.push(...name)
    count++
  }
  const end: number[] = []
  u32(end, 0x06054b50)
  for (const n of [0, 0, count, count]) u16(end, n)
  u32(end, central.length)
  u32(end, body.length)
  u16(end, 0)
  return Uint8Array.from([...body, ...central, ...end])
}

const W = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"`
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const CT = 'application/vnd.openxmlformats-officedocument.wordprocessingml'

/** A Word file whose title-page footnote holds the author's email, and one endnote. */
function docxWithNotes(): Uint8Array {
  return zip({
    '[Content_Types].xml': `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="${CT}.document.main+xml"/><Override PartName="/word/footnotes.xml" ContentType="${CT}.footnotes+xml"/><Override PartName="/word/endnotes.xml" ContentType="${CT}.endnotes+xml"/></Types>`,
    '_rels/.rels': `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`,
    'word/_rels/document.xml.rels': `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/footnotes" Target="footnotes.xml"/><Relationship Id="rId2" Type="${REL}/endnotes" Target="endnotes.xml"/></Relationships>`,
    'word/document.xml': `<?xml version="1.0"?><w:document ${W}><w:body><w:p><w:r><w:t>Ada Lovelace</w:t></w:r><w:r><w:footnoteReference w:id="1"/></w:r></w:p><w:p><w:r><w:t xml:space="preserve">The method</w:t></w:r><w:r><w:endnoteReference w:id="1"/></w:r></w:p></w:body></w:document>`,
    'word/footnotes.xml': `<?xml version="1.0"?><w:footnotes ${W}><w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:id="1"><w:p><w:r><w:footnoteRef/></w:r><w:r><w:t xml:space="preserve"> Correspondence: ada@example.org</w:t></w:r></w:p></w:footnote></w:footnotes>`,
    'word/endnotes.xml': `<?xml version="1.0"?><w:endnotes ${W}><w:endnote w:id="1"><w:p><w:r><w:endnoteRef/></w:r><w:r><w:t xml:space="preserve"> Described in full elsewhere.</w:t></w:r></w:p></w:endnote></w:endnotes>`,
  })
}

/** The preview's path for a Word file: mammoth, DOMPurify, then the notes. */
async function preview(bytes: Uint8Array): Promise<Document> {
  const out = await mammoth.convertToHtml({ buffer: Buffer.from(bytes) })
  const html = withNotes(sanitize(out.value))
  return new DOMParser().parseFromString(`<!doctype html><body>${html}</body>`, 'text/html')
}

describe('footnotes in the Word preview', () => {
  it('shows footnotes and endnotes as numbered notes at the end', async () => {
    const doc = await preview(docxWithNotes())
    const section = doc.querySelector('section.notes')
    expect(section?.querySelector('h2')?.textContent).toBe('Notes')
    expect(doc.body.lastElementChild).toBe(section)
    const notes = Array.from(section?.querySelectorAll('ol > li') ?? [])
    expect(notes.map((li) => li.textContent?.replace('↩', '').trim())).toEqual([
      'Correspondence: ada@example.org',
      'Described in full elsewhere.',
    ])
  })

  it('links each reference to its note and back, within the frame', async () => {
    const doc = await preview(docxWithNotes())
    const refs = Array.from(doc.querySelectorAll('sup a'))
    expect(refs.map((a) => a.textContent)).toEqual(['1', '2'])
    expect(refs[0]?.getAttribute('href')).toBe('about:srcdoc#footnote-1')
    expect(refs[0]?.getAttribute('aria-label')).toBe('Note 1')
    const back = doc.querySelector('#footnote-1 a')
    expect(back?.getAttribute('href')).toBe('about:srcdoc#footnote-ref-1')
    expect(back?.getAttribute('aria-label')).toBe('Back to the text')
  })

  it('leaves a document without notes as it was', () => {
    expect(withNotes('<p>Plain <a href="https://example.org">link</a></p>')).toBe(
      '<p>Plain <a href="https://example.org">link</a></p>',
    )
  })
})
